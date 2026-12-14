# ✈ Luftkampf

**Luftkampf** ist ein Dogfight-Spiel für den Browser: Kurvenkämpfe in historischen Propellerjägern oder modernen Jets, gegen Bots oder mit Freunden im Mehrspieler-Modus. Es braucht keine Installation und keinen eigenen Server, eine statische Seite (z. B. GitHub Pages) genügt.

▶ **Spielen:** `https://fabwag01.github.io/Luftkampf-Game/` (sobald GitHub Pages aktiv ist, siehe unten)

![Menü](docs/menu.jpg)

| Kurvenkampf über der Kanalküste | Jet-HUD mit Aufschaltung |
|---|---|
| ![WW2](docs/ww2.jpg) | ![Jet](docs/jet.jpg) |
| **Cockpit-Ansicht im Alpenpass** | **Pazifik-Atolle** |
| ![Cockpit](docs/cockpit.jpg) | ![Pazifik](docs/pazifik.jpg) |

---

## Inhalt

### Zwei Epochen
| Zweiter Weltkrieg | Moderne Jets |
|---|---|
| Propellerjäger mit Bordkanonen und MGs | Nachbrenner, Bordkanone, IR- und Radar-Lenkflugkörper, Täuschkörper |
| Reflexvisier, Rundinstrumente, Mini-Karte | Grünes Jet-HUD: Pitch-Leiter, Kurs-, Fahrt- und Höhenband, Flugbahnmarker, Aufschaltung mit Ton, Raketenwarnung, Radar |

### Flugzeuge (alle Modelle prozedural im Code erzeugt)
- **Supermarine Spitfire Mk IX**: elliptische Flügel, RAF-Tarnung, 2× 20 mm + 4× .303
- **Messerschmitt Bf 109 G-6**: Splittertarnung, Spiralspinner, Motorkanone + 2× 13 mm
- **North American P-51D Mustang**: blanke Metalloberfläche, Invasionsstreifen, 6× .50
- **Mitsubishi A6M2 Zero**: Sternmotor mit sichtbaren Zylindern, Abwurftank, 2× 20 mm + 2× 7,7 mm
- **JF-3 Falke**, **JD-7 Habicht**, **JS-9 Adler**: drei eigene, fiktive Jet-Entwürfe (Einstrahler, Canard-Delta, schwerer Zweistrahler) mit sichtbaren Raketen an den Aufhängungen

Die Modelle haben bewegliche Querruder, Höhen- und Seitenruder bzw. Canards, drehende Propeller mit Bewegungsunschärfe, Nachbrennerflammen, Cockpit mit Pilot, Blechstöße, Hoheitsabzeichen und Kennungen.

### Drei Karten
- **Kanalküste**: Kreidefelsen, Felder mit Hecken, Dörfer, Leuchttürme, Radarmasten, Frachtkonvois
- **Pazifik-Atolle**: Lagunen, rauchender Vulkan, Dschungelinseln mit Feldflugplatz, Flugzeugträger-Verband
- **Alpenpass**: Täler zwischen Dreitausendern, Bergsee, Dörfer mit Zwiebeltürmen, Burg

### Mission „Luftüberlegenheit“
Team Blau gegen Team Rot. Gewonnen hat, wer zuerst das Punkteziel erreicht oder bei Ablauf der Zeit vorne liegt. Bots füllen beide Teams auf und haben drei Stärkestufen (Rekrut, Veteran, Fliegerass). Sie fliegen Vorhalt-Angriffe, weichen aus, setzen Raketen und Täuschkörper ein und vermeiden Gelände und Kollisionen.

---

## Steuerung

| Taste | Funktion |
|---|---|
| **Maus** | Zielrichtung (Modus „Maus-Zielen“, das Flugzeug folgt automatisch) |
| **W / S** | Nase runter / hoch |
| **A / D** | Rollen |
| **Q / E** | Seitenruder |
| **R / F** (oder Shift / Strg) | Gas mehr / weniger (Jets: über 100 % = Nachbrenner) |
| **Leertaste / linke Maustaste** | Bordwaffen |
| **Rechte Maustaste / V** | Rakete abfeuern (Jets) |
| **1 / 2 / 3**, Mausrad | Kanone / IR-Rakete / Radar-Rakete |
| **X** | Täuschkörper |
| **C** | Kamera: Verfolger, Cockpit, weit |
| **Tab** | Punktestand |
| **M** | Ton an/aus |
| **Esc** | Pause, Raumlink, Einstellungen |

---

## Mehrspieler

1. **Mehrspieler-Raum erstellen**: Du bist Host. Im Pausenmenü (Esc) stehen der Raumcode und ein Einladungslink.
2. Freunde öffnen den Link (oder geben den Code ein) und wählen ihr Flugzeug.
3. Bots füllen die Teams automatisch auf. Wenn Menschen beitreten, verlassen Bots das Spiel.

**Technik:** Die Spieler verbinden sich direkt über WebRTC (Peer-to-Peer). Zum Verbindungsaufbau dient der kostenlose öffentliche PeerJS-Vermittlungsserver. Der Host berechnet die Bots, die Trefferpunkte und den Punktestand. Jeder Spieler fliegt sein eigenes Flugzeug lokal, damit es sich verzögerungsfrei anfühlt.

**Hinweise**
- In sehr restriktiven Netzen (manche Firmen- oder Mobilfunknetze mit symmetrischem NAT) kann die direkte Verbindung scheitern. Dafür bräuchte es einen TURN-Server.
- Der Host sollte das Spiel offen lassen. Im Hintergrund-Tab läuft die Simulation per Timer weiter.
- Eigener PeerJS-Server (optional): Hänge `?peer=host:port/pfad` an die URL.

---

## GitHub Pages aktivieren

1. Repository **öffentlich** machen: *Settings → General → Danger Zone → Change visibility → Public*. GitHub Pages ist im kostenlosen Plan nur für öffentliche Repos verfügbar.
2. *Settings → Pages → Build and deployment → Source: „Deploy from a branch“*, Branch **main**, Ordner **/ (root)** → *Save*.
3. Nach etwa einer Minute ist das Spiel unter `https://fabwag01.github.io/Luftkampf-Game/` erreichbar.

## Lokal starten

Wegen der ES-Module muss die Seite über einen Webserver geladen werden:

```bash
python3 -m http.server 8000
# dann http://localhost:8000 öffnen
```

Zum Ansehen einzelner Modelle: `dev/models.html?t=spitfire` (auch `bf109`, `p51`, `zero`, `falke`, `habicht`, `adler`; Ansicht mit `&v=q|s|t|f|c`).

---

## Projektstruktur

```
index.html            Menü, Overlays
css/style.css         Oberfläche
js/main.js            App: Menü, 3D-Vorschau, Eingabe, Kamera, Spielschleife
js/game.js            Spielzustand, Mission, Treffer, Respawn, Netzwerk-Sync
js/config.js          Flugzeug-, Waffen- und Raketenwerte, KI-Stufen
js/models/            Prozeduraler Modellbaukasten + 7 Flugzeuge
js/world/             Kartendefinitionen + Weltaufbau (Terrain, Wasser, Himmel, Objekte)
js/sim/               Flugphysik, Waffen/Raketen, Bot-KI
js/fx/                Partikel, Wolken, Leuchtspuren, Explosionen
js/ui/hud.js          WW2-HUD und Jet-HUD
js/net/net.js         PeerJS-Anbindung
js/audio.js           Synthetische Sounds (WebAudio)
vendor/               three.js r170, PeerJS 1.5.4 (MIT)
```

## Lizenzen / Hinweise

- [three.js](https://threejs.org) (MIT) und [PeerJS](https://peerjs.com) (MIT), Lizenztexte in `vendor/`.
- Die WW2-Flugzeuge sind vereinfachte, frei nachempfundene Modelle historischer Typen. Die modernen Jets sind eigene, fiktive Entwürfe. Alle Grafiken und Sounds werden zur Laufzeit erzeugt.
