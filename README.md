# SKUB

Sekvencirani generator kvarova: 5 glasova, 8 traka, do 64 koraka. Rađen prema javnom opisu ponašanja uređaja Neutral Labs SCROOGE (manual v1.1), sa sopstvenim imenom, panelom i kodom. Nije povezan sa Neutral Labs.

## Jedan kod za sve
| Folder | Šta je |
|---|---|
| `core/skub_core.h` | Cio zvuk i sekvencer, C++17 bez ijedne zavisnosti |
| `web/` | Interfejs i preseti, isti u pretraživaču i u pluginu |
| `plugin/` | JUCE omotač: VST3, AU, Standalone |
| `tests/` | Poređenje buildova bit po bit, DAW sync, test interfejsa |

## Build
- Web: `./build-web.sh` pravi `dist/SKUB.html` (clang, lld, python3).
- Plugin: `cmake -S plugin -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build --config Release`. CMake sam preuzima JUCE 8.0.15. Na macOS nastaje universal binary (arm64 + x86_64).
- Bez alata: na GitHub-u otvori Actions, Build SKUB, Run workflow, pa izaberi sistem (podrazumijevano Windows). Build usput testira gotov VST3 u hostu. Ne pokreće se sam na push.
- JUCE ima sopstvenu licencu (AGPLv3 ili komercijalna). Provjeri je prije prodaje zatvorenog plugina.

- Test plugina: `cmake -S tests/vst3 -B build-host -DJUCE_DIR=putanja/do/JUCE && cmake --build build-host`, pa pokreni `SkubHostTest putanja/do/SKUB.vst3`.
- `-DSKUB_WEB_UI=OFF` gradi VST3 bez prozora, za Linux mašine bez WebKit-a.

## Sync sa DAW-om
- Plugin: Sync = DAW (host). Pozicija paterna računa se iz pozicije pjesme, pa prati loop, skok i promjenu tempa.
- Pretraživač i Standalone: MIDI clock 24 PPQN sa Start, Stop, Continue i Song Position. Na računaru treba virtuelni MIDI port (macOS: IAC Driver, Windows: loopMIDI). Pretraživač: Chrome ili Edge.

## Klavijatura
- **Note: traka** svira izabranu traku hromatski, C3 (nota 60) je visina sa knoba. Raspon je dvije oktave gore i dolje.
- **Note: bubnjevi**: 36–40 su glasovi 1–5, 41 EXT, 42–43 MOD X/Y.
- **Note: kanali 1–5**: MIDI kanal bira glas.
- REC dok sekvencer svira upisuje note u ritmu. REC dok stoji upisuje korak po korak, strelica desno je pauza.
- Note po koraku je dodatak SKUB-a. Visina zavisi i od Poke napona, kao kod svakog izgladnjelog oscilatora.

## Šta je procjena
Manual ne daje šeme glasova, opsege knobova ni tačne krive. Ovo je modelirano po opisu, bez poređenja sa pravim uređajem: karakter 5 glasova i njihova 2 knoba, algoritam za MELT, opseg CHOP i GATE krive, trajanje SLEW-a, algoritam za RND.
