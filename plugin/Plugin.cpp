// VST3 / AU / Standalone shell. Sound and sequencer live in core/, the interface is the same page as in the browser.
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_gui_extra/juce_gui_extra.h>
#if SKUB_WEB_UI
 #include "SkubUI.h"
#endif
#include "skub_core.h"
using namespace juce;

struct Processor final : AudioProcessor
{
    static constexpr int numParams = 26;
    static BusesProperties buses()
    {
        auto b = BusesProperties().withOutput ("Main A/B", AudioChannelSet::stereo(), true);
        for (int i = 1; i <= 5; ++i) b = b.withOutput ("Voice " + String (i), AudioChannelSet::mono(), false);
        return b.withOutput ("EXT", AudioChannelSet::mono(), false);
    }

    Processor() : AudioProcessor (buses())
    {
        engine.init (48000); shadow.init (48000); shadow.s.sync = skub::HOST;
        static const char* names[] { "Volume", "Knob 1", "Knob 2", "Out A-B", "Mod X-Y" };
        for (int i = 0; i < numParams; ++i)
        {
            const bool sw = i < 25 && i % 5 > 2;
            const auto name = i == 25 ? String ("Master") : "V" + String (i / 5 + 1) + " " + names[i % 5];
            params[i] = new AudioParameterFloat (ParameterID { "p" + String (i), 1 }, name,
                                                 NormalisableRange<float> (0.0f, sw ? 2.0f : 1.0f, sw ? 1.0f : 0.0f), shadow.s.param[i]);
            addParameter (params[i]);
        }
        queue.reserve (4096); taken.reserve (4096);
    }

    // ---- called by the interface ----
    void command (int op, float a, float b, float c, float d)
    {
        if (op == skub::C_SYNC) { wantHost = a > 1.5f; shadow.s.sync = (int) a; return; }
        if (op == skub::C_PARAM && a >= 0 && a < numParams)
        {
            auto* p = params[(int) a];
            p->beginChangeGesture(); *p = b; p->endChangeGesture();
            return;
        }
        const SpinLock::ScopedLockType l (lock);
        shadow.cmd (op, a, b, c, d);
        if (queue.size() < 4096) queue.push_back ({ op, a, b, c, d });
    }
    void pattern (int slot, const Array<var>& v)
    {
        if (slot < 0 || slot >= skub::SLOTS || v.size() != skub::PSIZE) return;
        const SpinLock::ScopedLockType l (lock);
        for (int i = 0; i < skub::PSIZE; ++i) shadow.s.pat[slot][i] = (float) (double) v[i];
        if (slot == skub::WORK)
            queue.erase (std::remove_if (queue.begin(), queue.end(), [] (const Cmd& q) { return q.op >= skub::C_FIELD && q.op <= skub::C_GLB; }), queue.end());
        dirty |= 1 << slot;
    }

    // ---- audio ----
    void prepareToPlay (double rate, int) override
    {
        const SpinLock::ScopedLockType l (lock);
        engine.init ((float) rate); engine.s = shadow.s; queue.clear(); dirty = 0;
    }
    void releaseResources() override {}

    using AudioProcessor::processBlock;
    void processBlock (AudioBuffer<float>& audio, MidiBuffer& midi) override
    {
        ScopedNoDenormals nd;
        {
            const SpinLock::ScopedTryLockType l (lock);
            if (l.isLocked())
            {
                if (reload) { const int sync = engine.s.sync; engine.s = shadow.s; engine.s.sync = sync; reload = false; dirty = 0; queue.clear(); }
                for (int i = 0; i < skub::SLOTS; ++i) if (dirty >> i & 1) std::copy_n (shadow.s.pat[i], skub::PSIZE, engine.s.pat[i]);
                dirty = 0; taken.swap (queue); status = engine.st;
            }
        }
        for (auto& q : taken) engine.cmd (q.op, q.a, q.b, q.c, q.d);
        taken.clear();
        for (int i = 0; i < numParams; ++i) engine.s.param[i] = params[i]->get();

        // DAW sync: the pattern position is computed from the song position, so loops and jumps stay locked.
        if (wantHost)
        {
            bool have = false;
            if (auto* ph = getPlayHead())
                if (auto pos = ph->getPosition())
                    if (auto ppq = pos->getPpqPosition())
                    {
                        engine.host (*ppq * 4.0, (float) pos->getBpm().orFallback (120.0), pos->getIsPlaying());
                        have = true;
                    }
            if (! have && engine.s.sync != skub::MIDICLK) engine.cmd (skub::C_SYNC, skub::MIDICLK, 0, 0, 0);   // standalone: follow MIDI clock
        }
        else if (engine.s.sync != skub::INTERNAL) { engine.cmd (skub::C_SYNC, skub::INTERNAL, 0, 0, 0); engine.cmd (skub::C_RUN, 0, 0, 0, 0); }

        audio.clear();
        int done = 0;
        const int total = audio.getNumSamples();
        auto render = [&] (int until)
        {
            while (done < until)
            {
                const int n = jmin (until - done, skub::MAXN);
                engine.process (n);
                for (int bus = 0; bus < getBusCount (false); ++bus)
                {
                    auto out = getBusBuffer (audio, false, bus);
                    for (int ch = 0; ch < out.getNumChannels(); ++ch) out.copyFrom (ch, done, engine.out[bus == 0 ? ch : bus + 1], n);
                }
                done += n;
            }
        };
        for (const auto meta : midi)
        {
            render (jlimit (done, total, meta.samplePosition));
            const auto m = meta.getMessage();
            if (m.isNoteOnOrOff())
            {
                const float vel = m.isNoteOn() ? m.getFloatVelocity() : 0.0f;
                engine.midi (m.getNoteNumber(), vel, m.getChannel() - 1);
                const int w = noteWrite.load(), next = (w + 1) % 256;          // hand it to the interface for recording
                if (next != noteRead.load()) { notes[w] = { (float) m.getNoteNumber(), vel, (float) (m.getChannel() - 1), engine.st.pos }; noteWrite = next; }
            }
            else if (engine.s.sync != skub::MIDICLK) continue;
            else if (m.isMidiClock()) engine.cmd (skub::C_TICK, 0, 1.0f / 6.0f, 0, 0);
            else if (m.isMidiStart()) engine.cmd (skub::C_MSTART, 0, 0, 0, 0);
            else if (m.isMidiStop()) engine.cmd (skub::C_MSTOP, 0, 0, 0, 0);
            else if (m.isMidiContinue()) engine.cmd (skub::C_MCONT, 0, 0, 0, 0);
            else if (m.isSongPositionPointer()) engine.cmd (skub::C_MPOS, (float) m.getSongPositionPointerMidiBeat(), 0, 0, 0);
        }
        render (total);
        midi.clear();
    }

    // ---- project state: engine settings (work even if the window is never opened) + the interface's own session ----
    void getStateInformation (MemoryBlock& out) override
    {
        MemoryOutputStream o (out, false);
        o.writeInt (0x534B5542); o.writeInt ((int) sizeof (skub::Settings));
        for (auto* p : params) o.writeFloat (p->get());
        { const SpinLock::ScopedLockType l (lock); stateCopy = shadow.s; }
        MemoryOutputStream z; { GZIPCompressorOutputStream g (z); g.write (&stateCopy, sizeof (stateCopy)); }
        o.writeInt ((int) z.getDataSize()); o.write (z.getData(), z.getDataSize());
        const ScopedLock sl (textLock); o.writeString (session);
    }
    void setStateInformation (const void* data, int size) override
    {
        MemoryInputStream in (data, (size_t) size, false);
        if (in.readInt() != 0x534B5542 || in.readInt() != (int) sizeof (skub::Settings)) return;
        float values[numParams]; for (auto& v : values) v = in.readFloat();
        const int n = in.readInt(); if (n < 0 || n > size) return;
        MemoryBlock z; in.readIntoMemoryBlock (z, n);
        MemoryInputStream zi (z, false); GZIPDecompressorInputStream g (zi);
        auto loaded = std::make_unique<skub::Settings>();
        if (g.read (loaded.get(), (int) sizeof (skub::Settings)) != (int) sizeof (skub::Settings)) return;
        for (int i = 0; i < numParams; ++i) *params[i] = values[i];   // only once the whole block has proved readable
        wantHost = loaded->sync == skub::HOST;
        { const SpinLock::ScopedLockType l (lock); shadow.s = *loaded; reload = true; }
        { const ScopedLock sl (textLock); session = in.readString(); }
        stateVersion++;
    }

    static File presetFile() { return File::getSpecialLocation (File::userApplicationDataDirectory).getChildFile ("SKUB/presets.json"); }
    AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }
    const String getName() const override { return "SKUB"; }
    bool acceptsMidi() const override { return true; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 1.0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const String getProgramName (int) override { return {}; }
    void changeProgramName (int, const String&) override {}
    bool isBusesLayoutSupported (const BusesLayout& l) const override
    {
        if (l.getMainOutputChannelSet() != AudioChannelSet::stereo()) return false;
        for (int i = 1; i < l.outputBuses.size(); ++i) if (! l.outputBuses[i].isDisabled() && l.outputBuses[i] != AudioChannelSet::mono()) return false;
        return true;
    }

    struct Cmd { int op; float a, b, c, d; };
    struct Note { float note, vel, ch, pos; }; Note notes[256] {}; std::atomic<int> noteWrite { 0 }, noteRead { 0 };
    AudioParameterFloat* params[numParams];
    SpinLock lock; CriticalSection textLock;
    skub::Engine engine, shadow;                     // engine: audio thread only. shadow: what the interface last asked for.
    skub::Settings stateCopy; skub::Engine::Status status {};
    std::vector<Cmd> queue, taken; int dirty = 0; bool reload = false;
    std::atomic<bool> wantHost { true }; std::atomic<int> stateVersion { 0 };
    String session;
};

#if SKUB_WEB_UI
struct Editor final : AudioProcessorEditor, private Timer
{
    explicit Editor (Processor& p) : AudioProcessorEditor (p), proc (p), web (options())
    {
        addAndMakeVisible (web);
        setResizable (true, true); setResizeLimits (912, 504, 3040, 1680); getConstrainer()->setFixedAspectRatio (1520.0 / 840.0); 
        int w = 1368;                                                                // 19 inch x 6U, but never larger than the screen
        if (auto* d = Desktop::getInstance().getDisplays().getPrimaryDisplay())
            w = jlimit (912, 1368, jmin (d->userArea.getWidth() * 9 / 10, d->userArea.getHeight() * 85 / 100 * 1520 / 840));
        setSize (w, w * 840 / 1520);
        web.goToURL (WebBrowserComponent::getResourceProviderRoot());
        startTimerHz (30);
    }
    void resized() override { web.setBounds (getLocalBounds()); }

    WebBrowserComponent::Options options()
    {
        return WebBrowserComponent::Options {}
            .withBackend (WebBrowserComponent::Options::Backend::webview2)
            .withWinWebView2Options (WebBrowserComponent::Options::WinWebView2 {}.withUserDataFolder (File::getSpecialLocation (File::tempDirectory).getChildFile ("SKUB")))
            .withNativeIntegrationEnabled()
            .withEventListener ("cmd", [this] (var v) { if (auto* a = v.getArray()) for (int i = 0; i + 4 < a->size(); i += 5) proc.command ((int) a->getReference (i), f (*a, i + 1), f (*a, i + 2), f (*a, i + 3), f (*a, i + 4)); })
            .withEventListener ("pat", [this] (var v) { if (auto* a = v["pat"].getArray()) proc.pattern ((int) v["slot"], *a); })
            .withEventListener ("session", [this] (var v) { { const ScopedLock l (proc.textLock); proc.session = v.toString(); } proc.updateHostDisplay (AudioProcessorListener::ChangeDetails().withNonParameterStateChanged (true)); })
            .withEventListener ("presets", [] (var v) { auto file = Processor::presetFile(); file.getParentDirectory().createDirectory(); file.replaceWithText (v.toString()); })
            .withEventListener ("hello", [this] (var) { boot(); })
            .withResourceProvider ([] (const String& path) -> std::optional<WebBrowserComponent::Resource>
            {
                if (path != "/" && path != "/index.html") return std::nullopt;
                auto* d = reinterpret_cast<const std::byte*> (SkubUI::SKUB_html);
                return WebBrowserComponent::Resource { std::vector<std::byte> (d, d + SkubUI::SKUB_htmlSize), "text/html" };
            });
    }

private:
    static float f (const Array<var>& a, int i) { return (float) (double) a[i]; }
    void boot()
    {
        auto o = std::make_unique<DynamicObject>();
        { const ScopedLock l (proc.textLock); o->setProperty ("session", proc.session); }
        o->setProperty ("presets", Processor::presetFile().loadFileAsString());
        o->setProperty ("standalone", proc.wrapperType == AudioProcessor::wrapperType_Standalone);
        version = proc.stateVersion; ready = true; std::fill (std::begin (sent), std::end (sent), -1.0f);
        web.emitEventIfBrowserIsVisible ("boot", var (o.release()));
    }
    void timerCallback() override
    {
        if (! ready) return;
        if (version != proc.stateVersion) { boot(); return; }
        skub::Engine::Status s; { const SpinLock::ScopedLockType l (proc.lock); s = proc.status; }
        auto o = std::make_unique<DynamicObject>(); Array<var> level, step;
        for (int i = 0; i < skub::TR; ++i) { level.add (s.level[i]); step.add (s.step[i]); }
        o->setProperty ("level", level); o->setProperty ("step", step); o->setProperty ("pos", s.pos); o->setProperty ("running", s.running);
        o->setProperty ("chain", s.chainPos); o->setProperty ("bpm", s.bpm); o->setProperty ("locked", s.locked);
        web.emitEventIfBrowserIsVisible ("status", var (o.release()));
        Array<var> played;
        for (int r = proc.noteRead.load(); r != proc.noteWrite.load(); r = (r + 1) % 256)
        { const auto& n = proc.notes[r]; played.add (Array<var> { n.note, n.vel, n.ch, n.pos }); proc.noteRead = (r + 1) % 256; }
        if (! played.isEmpty()) web.emitEventIfBrowserIsVisible ("midi", played);
        bool changed = false; Array<var> ps;
        for (int i = 0; i < Processor::numParams; ++i) { const float v = proc.params[i]->get(); changed |= v != sent[i]; sent[i] = v; ps.add (v); }
        if (changed) web.emitEventIfBrowserIsVisible ("params", ps);
    }
    Processor& proc; WebBrowserComponent web; bool ready = false; int version = 0; float sent[Processor::numParams] {};
};

AudioProcessorEditor* Processor::createEditor() { return new Editor (*this); }
#else
AudioProcessorEditor* Processor::createEditor() { return new GenericAudioProcessorEditor (*this); }
#endif
AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new Processor(); }
