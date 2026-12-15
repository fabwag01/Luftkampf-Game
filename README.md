# ✈ Luftkampf

**Luftkampf** ist ein Dogfight-Spiel für den Browser: Kurvenkämpfe in historischen Propellerjägern oder modernen Jets, gegen Bots oder mit Freunden im Mehrspieler-Modus. Es braucht keine Installation und keinen eigenen Server, eine statische Seite (z. B. GitHub Pages) genügt.

▶ **Spielen:** `https://fabwag01.github.io/Luftkampf-Game/` (sobald GitHub Pages aktiv ist, siehe unten)

![Menü](docs/menu.jpg)

| Kurvenkampf über der Kanalküste | Jet-HUD mit Aufschaltung |
|---|---|
| ![WW2](docs/ww2.jpg) | ![Jet](docs/jet.jpg) |
| **Cockpit-Ansicht im Alpenpass** | **Pazifik-Atolle** |
| ![Cockpit](docs/cockpit.jpg) | ![Pazifik](docs/pazifik.jpg) |
| **Bauernhof mit Windmühle (Kanalküste)** | **Alpendorf mit Zwiebelturm** |
| ![Hof](docs/hof.jpg) | ![Alpendorf](docs/alpendorf.jpg) |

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

Die Modelle haben bewegliche Querruder, Höhen- und Seitenruder bzw. Canards, drehende Propeller mit Bewegungsunschärfe, Cockpit mit Pilot, Hoheitsabzeichen und Kennungen. Dazu kommen Details wie Flügel-Rumpf-Übergänge, Staurohre, Antennen und Spornräder, Blechstöße und Nietreihen per Shader sowie bei Jets Anstellwinkelgeber, Formationsleuchten und Täuschkörper-Werfer.

**Animationen:** Schubdüsen mit verstellbaren Klappen und Glühen je nach Leistung, Nachbrennerflammen, ausfahrende Luftbremsen, Flaperons bei hohem Anstellwinkel, Pilotenkopf, der dem Gegner nachschaut, Auspuffflammen, Kondensstreifen an Flügelspitzen und LERX bei hoher Last, Kondensstreifen in großer Höhe. Bei Treffern reißen Flügel oder Leitwerk ab und trudeln als eigene Teile zu Boden.

### Drei Karten
- **Kanalküste**: Kreidefelsen mit Bunkern, Felder mit Furchen, Hecken und Feldwegen, Wälder, Bauernhöfe mit Scheunen, Heuballen und drehenden Windmühlen, Pappelreihen, Dörfer und eine Hafenstadt mit Fischerbooten, Leuchttürme, Radarmasten, Frachtkonvois
- **Pazifik-Atolle**: türkise Lagunen mit Riffen, Sandstrände mit Kanus, Pfahlbau-Dörfer, rauchender Vulkan, Dschungelinseln, Feldflugplatz auf einem Plateau mit Hangars, Kontrollturm, Zeltlager, Tanks, Flak-Stellungen und drehendem Radar, Flugzeugträger-Verband
- **Alpenpass**: Täler zwischen Dreitausendern, Bergsee mit Staumauer, Bergwälder mit verschneiten Fichten, Felsen, Chalets mit Balkon und Blumenkästen, Heustadel auf den Almen, Kirchen mit Zwiebelturm, Seilbahn mit fahrenden Gondeln, Burg

**Low-Poly-Objekte:** Bäume, Büsche, Felsen, Gebäude, Boote und Anlagen sind facettierte Low-Poly-Modelle mit flacher Schattierung. Sie werden im Code erzeugt und instanziert gezeichnet, also mit einem Draw-Call pro Objektart. Bäume wiegen sich leicht im Wind.

**Grafik:** Das Gelände nutzt kleine, kachelbare Texturen (Gras, Fels, Sand, Schnee) mit 64 oder 128 px, die beim Start im Browser erzeugt und je nach Hangneigung und Höhe gemischt werden. Wolken werfen Schatten an genau der Stelle, wo sie am Himmel stehen. Das Wasser färbt sich nach der Tiefe (Lagune, Riff, offene See) und hat Uferschaum und Brandung. Bäume und Häuser sind instanziert und werden jenseits der Sichtweite ausgeblendet.

**Grafikstufen:**

| | Niedrig | Mittel (Standard) | Hoch |
|---|---|---|---|
| Gelände-Shader | einfach, ohne Detailtexturen | einfach, Detailtexturen in der Nähe | aufwendig (PBR, Fels dreiachsig projiziert, Relief) |
| Texturen | 64 px | 128 px | 128 px |
| Bäume | 1 500, bis 3 km | 4 000, bis 4,5 km | 9 000, bis 8 km |
| Schatten | keine | nur an Flugzeugen | Flugzeuge und Gelände |
| Flugzeugmodelle | grob | mittel | voll |
| Kantenglättung | aus | an | an |

Entfernte Flugzeuge werden ohne Kleinteile gezeichnet. Unter **Pause** lassen sich zwei Optionen einstellen: **Auflösung automatisch anpassen** (Standard: an) senkt die Renderauflösung schrittweise, sobald die Bildrate unter etwa 42 FPS fällt, und hebt sie wieder an, wenn es flüssig läuft. **Bildrate anzeigen** blendet oben links FPS und Auflösung ein. Ruckelt es auf einem schwachen Rechner trotzdem, hilft die Stufe **Niedrig**.

### Flugmodell (Arcade)
Das Flugmodell ist auf direktes, ruhiges Arcade-Fliegen ausgelegt, behält aber die Leistungsunterschiede der Flugzeuge:

- **Drehraten-Steuerung:** Knüppel bzw. Autopilot geben Nick-, Roll- und Gierraten vor. Die Raten setzen mit kurzer Verzögerung ein, ohne Überschwingen. Ohne Eingabe hält das Flugzeug seine Lage, es pendelt nicht nach.
- **Flugbahn folgt der Nase:** Auftrieb und Seitenkraft drehen die Flugbahn zur Nase. Begrenzt wird das durch die verfügbare G-Last bei der aktuellen Fahrt. Daraus ergeben sich Eckgeschwindigkeit und Energieverlust im Kurvenkampf. Ist man zu langsam, sinkt das Flugzeug.
- **Rollen um den Fahrtvektor:** Auch unter Last rollt das Flugzeug sauber, ohne zu schieben.
- **Kein Trudeln:** Ein Anstellwinkel-Begrenzer verhindert das Abkippen. Wird man zu langsam, senkt sich die Nase sanft.
- **Maus-Zielen:** Ein gedämpfter Autopilot steuert das Flugzeug. Er nimmt die Drehrate der Zielrichtung vorweg und folgt so auch kurvenden Gegnern ohne Nachlauf. Nahe am Ziel hält er die Querlage und korrigiert fein mit Nicken und Seitenruder.
- **Antrieb und Widerstand:** Die Luftdichte folgt der Normatmosphäre. Propellermotoren haben eine Volldruckhöhe, Jets Nachbrenner und Triebwerks-Trägheit. Der Widerstand setzt sich aus Nullwiderstand, induziertem Widerstand und Kompressibilität nahe Mach 1 zusammen.
- **Kamera und Netz:** Die Verfolgerkamera glättet ihren Abstand zum Flugzeug, nicht die Weltposition, und ruckelt deshalb auch bei hoher Fahrt nicht. Flugzeuge anderer Spieler werden zwischen den Netzpaketen mit ihrer Drehrate vorhergesagt.
- **Waffen:** Geschosse haben Luftwiderstand und Fallkurve, der Vorhaltepunkt berücksichtigt beides.
- **Lenkflugkörper:** Sie nutzen echte Proportionalnavigation, Brennzeit, Massenverlust, Suchkopf-Schielwinkel, Annäherungszünder und Energieverlust im Kurvenflug.

### Schadensmodell und G-Kräfte
- **Treffer nach Baugruppe:** Motor, linker oder rechter Flügel, Leitwerk oder Rumpf.
- **Folgen von Schäden:** Ein Motorschaden kostet Leistung und erzeugt Rauch. Flügelschäden machen das Flugzeug asymmetrisch und lassen Treibstoff austreten. Bei schweren Treffern reißen Teile ab.
- **Schadensanzeige:** Bei WW2-Jägern zeigt eine kleine Draufsicht im Instrumentenbrett den Zustand jeder Baugruppe.
- **G-Kräfte:** Anhaltend hohe G-Last führt zu Tunnelblick bis zur Bewusstlosigkeit (G-LOC), starke negative Last zu Redout. WW2-Piloten vertragen dabei weniger als Jet-Piloten mit Anti-G-Anzug.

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
| **R** oder **Umschalt links** / **F** | Gas mehr / weniger (Jets: über 100 % = Nachbrenner) |
| **Leertaste / linke Maustaste** | Bordwaffen |
| **Rechte Maustaste / V** | Rakete abfeuern (Jets) |
| **1 / 2 / 3**, Mausrad | Kanone / IR-Rakete / Radar-Rakete |
| **X** | Täuschkörper |
| **B** | Luftbremse (Jets fahren sie bei Leerlauf automatisch aus) |
| **C** | Kamera: Verfolger, Cockpit, weit |
| **Tab** | Punktestand |
| **M** | Ton an/aus |
| **Esc** | Pause, Raumlink, Einstellungen |

Alle Aktionen außer Zielen mit der Maus, Waffenwechsel per Mausrad und Esc lassen sich unter **Tastenbelegung …** im Hauptmenü oder im Pausenmenü frei belegen. Jede Aktion hat zwei Plätze, auch Maustasten (links, rechts, Mitte, Seitentasten) sind möglich. Die Belegung wird im Browser gespeichert. Mit „Standard wiederherstellen“ kommt die obige Belegung zurück.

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

Zum Ansehen einzelner Modelle: `dev/models.html?t=spitfire` (auch `bf109`, `p51`, `zero`, `falke`, `habicht`, `adler`; Ansicht mit `&v=q|s|t|b|f|c`, Luftbremse mit `&ab=1`, Schub mit `&thr=0.5`). Karten ohne Spiel ansehen: `dev/world.html?m=kanal&x=0&z=0&alt=400` (auch `pazifik`, `alpen`). Mit `&t=none&focus=windmill:0:60` springt die Kamera zu einem Objekt (Objektart, Nummer, Abstand).

---

## Projektstruktur

```
index.html            Menü, Overlays
css/style.css         Oberfläche
js/main.js            App: Menü, 3D-Vorschau, Eingabe, Kamera, Spielschleife
js/game.js            Spielzustand, Mission, Treffer, Respawn, Netzwerk-Sync
js/config.js          Flugzeug-, Waffen- und Raketenwerte, KI-Stufen
js/models/            Prozeduraler Modellbaukasten + 7 Flugzeuge
js/world/             Kartendefinitionen, Weltaufbau (Terrain, Wasser, Himmel), Low-Poly-Objekte (props.js), Texturgenerator
js/sim/               Flugphysik (flight.js), Waffen/Raketen, Bot-KI
js/fx/                Partikel, Wolken, Leuchtspuren, Explosionen
js/ui/hud.js          WW2-HUD und Jet-HUD
js/net/net.js         PeerJS-Anbindung
js/audio.js           Synthetische Sounds (WebAudio)
vendor/               three.js r170, PeerJS 1.5.4 (MIT)
```

## Lizenzen / Hinweise

- [three.js](https://threejs.org) (MIT) und [PeerJS](https://peerjs.com) (MIT), Lizenztexte in `vendor/`.
- Die WW2-Flugzeuge sind vereinfachte, frei nachempfundene Modelle historischer Typen. Die modernen Jets sind eigene, fiktive Entwürfe. Alle Grafiken und Sounds werden zur Laufzeit erzeugt.
