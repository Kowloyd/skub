// 1) drives the plugin's processor like a DAW, with the interface thread busy at the same time
// 2) loads the finished .vst3 through a real VST3 host and plays it
#include "../../plugin/Plugin.cpp"
#include <thread>
static int failed = 0;
static void check (bool ok, const String& what) { std::cout << (ok ? "ok    " : "FAIL  ") << what << std::endl; failed += ! ok; }
struct Head : AudioPlayHead { double ppq = 0, bpm = 120; bool playing = true;
    Optional<PositionInfo> getPosition() const override { PositionInfo p; p.setPpqPosition (ppq); p.setBpm (bpm); p.setIsPlaying (playing); p.setTimeInSamples ((int64) (ppq * 60 / bpm * 48000)); p.setTimeInSeconds (ppq * 60 / bpm); p.setTimeSignature (AudioPlayHead::TimeSignature { 4, 4 }); return p; } };
static void fill (Processor& p)
{ for (int i = 0; i < 16; i += 4) { p.command (skub::C_FIELD, 0, (float) i, skub::ON, 1); p.command (skub::C_FIELD, 0, (float) i, skub::GATE, 0.5f); }
  for (int i = 2; i < 16; i += 4) { p.command (skub::C_FIELD, 1, (float) i, skub::ON, 1); p.command (skub::C_FIELD, 1, (float) i, skub::NOTE, 0.75f); } }
static std::vector<float> play (AudioProcessor& p, Head& h, int blocks, int size, MidiBuffer* first = nullptr)
{ std::vector<float> out; AudioBuffer<float> b (p.getTotalNumOutputChannels(), size); MidiBuffer m;
  for (int i = 0; i < blocks; ++i) { m.clear(); if (first && i == 0) m = *first; b.clear(); p.processBlock (b, m); out.insert (out.end(), b.getReadPointer (0), b.getReadPointer (0) + size); if (h.playing) h.ppq += size * h.bpm / 60 / 48000; }
  return out; }
static float rms (const std::vector<float>& v, size_t a = 0, size_t e = 0) { if (! e) e = v.size(); double s = 0; for (size_t i = a; i < e; ++i) s += v[i] * v[i]; return (float) std::sqrt (s / (double) (e - a)); }
static bool finite (const std::vector<float>& v) { for (float x : v) if (! std::isfinite (x) || std::abs (x) > 1.0f) return false; return true; }

int main (int argc, char** argv)
{
    ScopedJuceInitialiser_GUI gui;
    {
        // on the heap, as in a DAW: one processor is about 0.5 MB and Windows gives a program 1 MB of stack
        auto pOwner = std::make_unique<Processor>(); auto& p = *pOwner; Head h; p.setPlayHead (&h); p.prepareToPlay (48000, 512); fill (p);
        auto a = play (p, h, 200, 512); check (rms (a) > 0.02f && finite (a), "DAW playing: sound, rms " + String (rms (a), 3));
        int bad = 0; for (int i = 0; i < 400; ++i) { if (i == 200) h.ppq = 4.0 * 7; const double q = h.ppq * 4 + 512 * h.bpm / 60 / 48000 * 4; play (p, h, 1, 512); if (p.engine.st.step[0] != (int) std::floor (q - 1e-6) % 16) ++bad; }
        check (bad <= 2, "step follows song position through a jump, off in " + String (bad) + " of 400 blocks");
        h.playing = false; play (p, h, 150, 512); auto s = play (p, h, 50, 512); check (rms (s) < 1e-4f, "DAW stopped: silent");
        p.command (skub::C_PARAM, 1, 0.77f, 0, 0); p.command (skub::C_LEN, 1, 7, 0, 0); { const ScopedLock l (p.textLock); p.session = "{\"x\":1}"; }
        MemoryBlock st; p.getStateInformation (st);
        auto qOwner = std::make_unique<Processor>(); auto& q = *qOwner; Head h2; q.setPlayHead (&h2); q.setStateInformation (st.getData(), (int) st.getSize()); q.prepareToPlay (48000, 512);
        auto r = play (q, h2, 200, 512); check (rms (r) > 0.02f, "project reopened, window never opened: sound, rms " + String (rms (r), 3));
        check (std::abs (q.params[1]->get() - 0.77f) < 1e-3f && q.engine.s.pat[skub::WORK][skub::TR * skub::ST * skub::NF + 1] == 7 && q.session == "{\"x\":1}", "knob, track length and session restored, " + String ((int) st.getSize()) + " bytes");
        q.setStateInformation ("garbage!", 8); q.setStateInformation (st.getData(), (int) st.getSize() / 2); check (std::abs (q.params[1]->get() - 0.77f) < 1e-3f, "damaged project data is ignored");
        std::atomic<bool> stop { false }; std::thread ui ([&] { Random rnd (1); Array<var> pat; for (int i = 0; i < skub::PSIZE; ++i) pat.add (0.5f); pat.set (skub::PSIZE - 1, 0); for (int t = 0; t < 16; ++t) pat.set (skub::TR * skub::ST * skub::NF + t, t < 8 ? 16 : 1);
            while (! stop) { q.command (skub::C_FIELD, (float) rnd.nextInt (8), (float) rnd.nextInt (64), (float) rnd.nextInt (9), rnd.nextFloat()); if (rnd.nextInt (50) == 0) q.pattern (skub::WORK, pat); if (rnd.nextInt (200) == 0) { MemoryBlock z; q.getStateInformation (z); q.setStateInformation (z.getData(), (int) z.getSize()); } } });
        const auto t0 = Time::getMillisecondCounterHiRes(); auto z = play (q, h2, 3000, 256); const auto ms = Time::getMillisecondCounterHiRes() - t0; stop = true; ui.join();
        check (finite (z), "3000 blocks while the interface edits, loads and saves: clean, " + String (3000 * 256 / 48.0 / ms, 1) + "x real time");
        q.command (skub::C_SYNC, 0, 0, 0, 0); q.command (skub::C_RUN, 1, 0, 0, 0); h2.playing = false; play (q, h2, 4, 512); play (q, h2, 4, 512); q.command (skub::C_RUN, 1, 0, 0, 0); play (q, h2, 20, 512); check (q.engine.st.running == 1 && ! q.engine.st.locked, "internal clock runs while the DAW is stopped");
    }
    if (argc > 1)
    {
        AudioPluginFormatManager fm; fm.addFormat (std::make_unique<VST3PluginFormat>()); OwnedArray<PluginDescription> found; VST3PluginFormat f; f.findAllTypesForFile (found, File (argv[1]).getFullPathName());
        check (found.size() == 1, "VST3 found: " + (found.isEmpty() ? String ("-") : found[0]->name + ", " + found[0]->category));
        if (found.isEmpty()) return 1;
        String err; auto vst = fm.createPluginInstance (*found[0], 48000, 512, err); check (vst != nullptr, "VST3 loads " + err); if (! vst) return 1;
        check (vst->getBusCount (false) == 7, "outputs: main + 5 voices + EXT = " + String (vst->getBusCount (false)));
        Head h; h.playing = false; vst->setPlayHead (&h); vst->prepareToPlay (48000, 512);
        for (int n = 36; n < 41; ++n) { MidiBuffer m; m.addEvent (MidiMessage::noteOn (1, n, (uint8) 110), 100); auto o = play (*vst, h, 40, 512, &m); check (rms (o) > 0.004f && finite (o), "VST3 note " + String (n) + " sounds, rms " + String (rms (o), 3)); play (*vst, h, 60, 512); }
        auto* k = vst->getParameters()[1]; k->setValueNotifyingHost (0.9f); play (*vst, h, 4, 512); MemoryBlock st; vst->getStateInformation (st); k->setValueNotifyingHost (0.1f); play (*vst, h, 4, 512);
        vst->setStateInformation (st.getData(), (int) st.getSize()); play (*vst, h, 4, 512); check (std::abs (k->getValue() - 0.9f) < 0.01f, "VST3 parameter \"" + k->getName (40) + "\" survives save and load");
        vst->releaseResources();
    }
    std::cout << (failed ? "FAILED: " + String (failed) : String ("all passed")) << std::endl; return failed;
}
