# Przywracanie sesji po restarcie i układ terminali — projekt

## Po co

1. Po zamknięciu i ponownym otwarciu VS Code wracają karty terminali z sesjami Claude'a, ale **puste** (VS Code
   odtwarza karty z „persistent sessions”, w środku jest świeży `cmd`). Wznowienie sesji ze switchera otwiera
   **nową** kartę, a puste zostają.
2. Po restarcie laptopa trzeba ręcznie wznawiać każdą sesję po kolei.
3. Sesje Claude'a lądują w jednej prawej grupie kart. Chcę prawą stronę podzieloną na **górę i dół**, żeby widzieć
   dwie sesje naraz. Panel z dev serverem (dół, pod kodem) ma być niższy.

Dzisiejszy mechanizm: sesje to terminale w obszarze edytora. Switcher przy wznawianiu robi `code <projekt>`, czeka
na okno, naciska Ctrl+Alt+F9 (`workbench.action.createTerminalEditorSide` w profilu `vsc1`) i wpisuje
`claude --resume <id> [--name <TICKET>]` (`src/main/launcher.ts`, `openInTerminal`).

## Cele

1. **Koniec pustych kart po restarcie VS Code.**
2. **Przywracanie jednym kliknięciem**: sesje otwarte przed zamknięciem VS Code / restartem laptopa wracają, każda
   w swoim projekcie, z nazwą = ticketem.
3. **Układ prawej strony góra/dół**; nowa lub wznawiana sesja trafia do połówki z mniejszą liczbą sesji, przy
   remisie na górę.

## Poza zakresem

- Ustawianie wysokości panelu z dev serverem: VS Code nie daje na to polecenia ani ustawienia, a sam zapamiętuje
  rozmiar per workspace — wystarczy raz przeciągnąć. W ustawieniach switchera tylko podpowiedź o tym.
- Odczyt prawdziwego układu kart VS Code z zewnątrz (wymagałby rozszerzenia VS Code — to zostało usunięte i nie
  wraca).
- Przywracanie zwykłych terminali (dev server itp.).

## Anty-cele

- Switcher nie może nadpisać ani zepsuć `settings.json` / `keybindings.json` (komentarze, inne wpisy, formatowanie
  zostają). Zmiana tylko po kliknięciu użytkownika w Ustawieniach, z podglądem co zostanie zmienione.
- Przywracanie nie może wznowić sesji, które już działają (żadnych duplikatów).
- Nie wznawiać masowo starych sesji — tylko te otwarte w ostatnim „okresie pracy”.

## Decyzje użytkownika

- Wyłączyć odtwarzanie terminali w VS Code (rozwiązanie pustych kart).
- Prawa strona podzielona na górę i dół; sesja idzie do połówki z mniejszą liczbą kart, przy remisie na górę.
- Panel dev servera: zostaje ręcznie (VS Code pamięta).

- Skrót ustawia układ przy **każdym** otwarciu sesji; reset podziału do 50/50 jest akceptowany.

## Decyzje projektanta (do sprawdzenia)

### Rozstrzygnięcia po przeglądzie

- **Migawka = scalanie, nie zastępowanie.** Wpis `{ id, projectPath, lastLiveAt }` dodawany/odświeżany dla każdej
  żywej sesji przy każdym skanie. Wpis jest **usuwany**, gdy sesja przestaje być żywa, a jednocześnie co najmniej
  jedno okno VS Code nadal działa (celowe zamknięcie sesji lub okna). Gdy znikają wszystkie okna VS Code naraz
  (albo switcher startuje bez żadnego okna VS Code), wpisy zostają. Ręczne otwarcie jednej sesji po restarcie nie
  kasuje pozostałych. Limit 3 dni liczony od `lastLiveAt` każdego wpisu.
- **Przywracanie zawsze przez terminal w VS Code** (ścieżka `reopenAndResume`/`openInTerminal`), niezależnie od
  ustawienia „On click”. Reguła połówek i zapis `pane` dotyczą wyłącznie tej ścieżki; sesje „otwarte przez switcher”
  = otwarte tą ścieżką.
- **Klawisz zależy od profilu folderu w chwili otwarcia**: profil skonfigurowany → F9 (góra) / F10 (dół) według
  reguły; profil nieskonfigurowany lub skonfigurowany inaczej → dotychczasowe Ctrl+Alt+F9
  (`createTerminalEditorSide`), bez reguły połówek.
- **Rozpoznanie wpisów i konflikty**: wpis switchera = `key` + `command` (`runCommands` z naszym układem, albo stary
  `createTerminalEditorSide` na `ctrl+alt+f9`). Inny wpis użytkownika na `ctrl+alt+f9`/`ctrl+alt+f10` → status
  „konflikt”, podgląd pokazuje co zostanie zastąpione, zapis dopiero po potwierdzeniu, zawsze z kopią zapasową.
  `when` nowych skrótów: `terminalProcessSupported` (jak dziś).
- **Ticket i połówka przy przywracaniu liczone na nowo** (aktualny ticket sesji z override; połówka z reguły). W
  migawce nie trzymamy ani ticketu, ani połówki.
- **Błędy i kolejka**: wszystkie wznowienia przez VS Code (kliknięcia i przywracanie) idą przez jedną kolejkę, jedno
  naraz. Sesja, której wznowienie się nie udało, zostaje w migawce (można ponowić) i pokazuje się istniejące okno
  „Couldn't auto-resume” z poleceniem do skopiowania.

### Konfiguracja VS Code (sekcja „VS Code layout” w Ustawieniach switchera)

Przycisk **„Configure VS Code”** pokazuje podgląd i po potwierdzeniu zapisuje do **każdego** profilu VS Code
używanego przez foldery z sesjami. Profil folderu: `%APPDATA%/Code/User/globalStorage/storage.json` →
`profileAssociations.workspaces[<file URI folderu>]` (np. `3f07bd1` = `vsc1` →
`%APPDATA%/Code/User/profiles/3f07bd1/`; `__default__profile__` albo brak wpisu → `%APPDATA%/Code/User/`).
Sprawdzone: dziś część folderów (np. `krs-fo-smarttv`) jest na profilu domyślnym, reszta na `vsc1`.

- `settings.json`: `"terminal.integrated.enablePersistentSessions": false`.
- `keybindings.json`: dwa skróty używające wbudowanego `runCommands`:
  - `ctrl+alt+f9` → `vscode.setEditorLayout` z układem *kolumna kodu | prawa kolumna podzielona góra/dół*,
    fokus prawej górnej grupy, `workbench.action.createTerminalEditor`;
  - `ctrl+alt+f10` → to samo, ale fokus prawej dolnej grupy.
  Istniejący wpis `ctrl+alt+f9` → `createTerminalEditorSide` zostaje zastąpiony (to wpis, który dodał setup
  switchera).
- Edycja przez `jsonc-parser` (`modify` + `applyEdits`), żeby zachować komentarze i formatowanie. Kopia zapasowa
  obu plików obok (`*.bak-claude-sessions`) przed zapisem.
- Status w Ustawieniach: „skonfigurowane / niekonfigurowane / skonfigurowane inaczej”.

Układ (`vscode.setEditorLayout`):
`{ orientation: 0, groups: [{ size: 0.5 }, { size: 0.5, groups: [{ size: 0.5 }, { size: 0.5 }] }] }`.
Który indeks grupy (`focusSecondEditorGroup` / `focusThirdEditorGroup`) to prawa góra, a który prawy dół —
**do sprawdzenia w działającym VS Code**; plan musi to zweryfikować zanim cokolwiek zapisze na stałe.

### Wybór połówki

- Switcher zapamiętuje w `state.json` `pane: Record<sessionId, 'top' | 'bottom'>` dla sesji, które sam otworzył.
- Przy otwieraniu sesji w folderze F: liczy sesje **żywe** (`isLive`) z F zapisane jako `top` i jako `bottom`;
  wybiera mniejszą, remis → `top`. Naciska odpowiedni skrót (`F9` góra, `F10` dół).
- Sesje, których switcher nie otwierał (np. uruchomione z rozszerzenia Claude Code), nie są liczone — to znane
  przybliżenie.
- Wpisy dla sesji nieżywych są czyszczone przy każdym zapisie stanu.

### Przywracanie

- Switcher utrzymuje **migawkę otwartych sesji** według zasad z sekcji „Rozstrzygnięcia po przeglądzie”.
- Gdy w migawce są sesje, które teraz nie są żywe: w nagłówku listy pojawia się pasek
  **„Przywróć N sesji z ostatniej pracy”** z przyciskami *Przywróć* i *Odrzuć*.
- *Przywróć*: grupuje sesje po projekcie, dla każdego projektu otwiera VS Code i po kolei (kolejka, jedna naraz)
  wznawia sesje według reguły połówki. Sesja żywa w chwili przywracania jest pomijana. Udane wpisy znikają z
  migawki, nieudane zostają.
- *Odrzuć*: czyści migawkę.
- Migawka starsza niż 3 dni jest ignorowana (żeby po urlopie nie wznawiać wszystkiego).
- Przywracanie działa także bez konfiguracji układu (wtedy wszystkie do jednej grupy jak dziś, przez
  `createTerminalEditorSide`).

## Zostawione budowniczemu

- Wygląd paska przywracania i sekcji ustawień (styl jak reszta UI).
- Czasy oczekiwania między kolejnymi wznowieniami w tym samym oknie (dziś skrypt PowerShell czeka na okno do 40 s;
  kolejne sesje mogą iść szybciej).
- Testy: czysta logika (wybór połówki, aktualizacja migawki, wybór sesji do przywrócenia, wykrycie profilu,
  edycja JSONC) w Vitest; ręczna weryfikacja w VS Code: układ, który indeks grupy jest która połówka, brak pustych
  kart po restarcie, przywracanie.
