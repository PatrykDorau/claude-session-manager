# Karty zadań, pewne przypisanie ticketu i pasek przy krawędzi — projekt

## Po co

Claude Sessions źle przypisuje zadania do sesji. Branch w wierszu to branch, na którym repo stało przy
**ostatniej** wiadomości transkryptu (`scanner.ts` bierze `tail.gitBranch` przed `head.gitBranch`), a ticket
liczony jest głównie z tego brancha. Kiedy w jednym folderze (np. `tigo-fo-smarttv`) przełączam branch pod nowe
zadanie, stare sesje z tego folderu przejmują nowy branch i ticket. Na wierszu widać wtedy ticket jednego
zadania obok brancha innego.

Mój zwyczaj jest stały: pracując nad zadaniem, **zawsze** wpisuję kod z Jiry w pierwszym prompcie. To jedyny
pewny sygnał. Do tego lista ma się czytać „po zadaniach”, a nie po pojedynczych sesjach. Okno ma też mieć sensowne
miejsce na ekranie: teraz wisi luźno u góry monitora laptopa (tam są Slack i przeglądarka testowa; monitor główny
to przeglądarka, prawy to VS Code).

## Cele

1. **Ticket wyłącznie z pierwszego promptu.** Branch nie ma żadnego wpływu na ticket.
2. **Jedna karta na zadanie**, z rozwijaną listą jego sesji.
3. **Tytuł zadania z Jiry** zamiast pierwszego promptu.
4. **Etap workflow na karcie** (brainstorm → … → MR).
5. **Szybkie akcje karty:** folder w `Opis zadan`, MR w GitLabie, Jira.
6. **Wyraźniejszy przycisk wyszukiwarki i filtrów.**
7. **Przyklejanie okna do krawędzi** jako pionowy pasek na pełną wysokość.

## Poza zakresem

- Pokazywanie brancha w wierszu lub na karcie: znika całkowicie.
- Popup z ręczną weryfikacją przypisań. Przy zasadzie „tylko pierwszy prompt” nie jest potrzebny, a istniejące
  ręczne nadpisanie ticketu („Set ticket…”, `TicketPicker`) wystarcza na rzadkie pomyłki.
- Przyklejanie do górnej i dolnej krawędzi.
- Automatyczne chowanie sesji bez zadania, obsługa z klawiatury: odłożone.

## Czego nie zepsuć (anty-cele)

- Zadanie, którego kod jest w pierwszym prompcie, nigdy nie może trafić pod inny ticket z powodu brancha.
- Sesja bez kodu w pierwszym prompcie nie może dostać ticketu „z powietrza” (np. z dalszych wiadomości albo z brancha).
- Etap workflow nie może cofać się ani migać przy każdym skanie; liczony jest raz na zmianę transkryptu.
- Pasek nie może domyślnie spychać innych okien ani być zawsze na wierzchu.
- Bez regresji: statusy na żywo, przełączanie okien, wznawianie, powiadomienia, liczniki usage, finished.

## Ograniczenia

- Aplikacja Electron + Vue, tylko Windows, układ `src/main` / `src/renderer` (refaktor `src/core` odrzucony,
  leży w `stash@{0}`).
- Styl kodu z `~/.claude/CLAUDE.md`: named exports, nazwane funkcje strzałkowe w nowym kodzie, booleany z
  prefiksem `is`, bez komentarzy, minimalny diff, nic nie commitujemy.
- `src/main/finished.ts` ma bajty NUL (zapisany jako UTF-16 lub podobnie). Jeśli trzeba go zmienić, najpierw
  sprawdzić kodowanie i zapisać jako UTF-8, nie zostawiając śmieci.

## Decyzje użytkownika

### 1. Ticket

- Ticket sesji = kod Jiry znaleziony w **pierwszym prompcie wpisanym przez użytkownika**. Nie w dalszych
  wiadomościach, nie w branchu.
- Brak kodu w pierwszym prompcie → sesja „bez zadania”.
- Ręczne nadpisanie (`ticketOverride`) dalej ma pierwszeństwo.
- Branch znika z UI.
- Bez migracji: stare sesje, które miały ticket tylko z brancha, przechodzą do No task (także historia).

### 2. Sekcje listy

- **Tasks** — karty zadań. Kolejność: przypięte ★ na górze, potem karty z sesją „needs you”, potem „working”,
  potem z sesją otwartą, potem według ostatniej aktywności. Kolor kropki karty = najpilniejsza sesja.
- **No task** — płaska lista sesji bez ticketu; otwarte i przypięte ★ na górze, reszta według aktywności.
- **Finished** — zakończone karty i zakończone sesje bez zadania (zwinięte domyślnie, jak teraz).
- Sekcja **Watched znika**. Gwiazdka ★ zostaje i przypina kartę albo sesję na górę jej sekcji.

### 3. Pasek przy krawędzi

- Przycisk „przyklej” w nagłówku. Okno przykleja się do **bliższej (lewej lub prawej) krawędzi monitora, na
  którym aktualnie jest**, na pełną wysokość obszaru roboczego (bez taskbara).
- Szerokość ustawiana przeciągnięciem wewnętrznej krawędzi; zapamiętywana.
- Drugi klik odkleja i przywraca poprzedni rozmiar i pozycję. Stan przyklejenia przetrwa restart.
- Dwie opcje w Ustawieniach, obie **domyślnie wyłączone**:
  - „Rezerwuj miejsce (spychaj okna)” — pasek rezerwuje pas ekranu jak taskbar (Windows AppBar), więc
    zmaksymalizowane okna kończą się przy pasku.
  - „Zawsze na wierzchu, gdy przyklejony”.

### 4. Przycisk wyszukiwarki i filtrów

Już istnieje (lupa w nagłówku, `App.vue:133`), ale trudno go znaleźć. Zostaje, zmienia się: ikona lejka i licznik
aktywnych filtrów (np. „⧩ 2”), gdy wpisana jest fraza lub wybrany status inny niż All, tak żeby było widać, że lista
jest przefiltrowana, nawet gdy pasek filtrów jest schowany.

## Decyzje projektanta (do sprawdzenia przez użytkownika)

- **Wykrywanie pierwszego promptu:** pierwszy wpis `type: "user"` z tekstem pochodzącym od człowieka. Pomijamy wpisy
  `isMeta`, wpisy narzędzi (`tool_result`), caveat/hook-injected (`<local-command-caveat>`,
  `<system-reminder>` itp.) i wpisy powstałe przy kompaktowaniu. Polecenie typu
  `/superpowers:brainstorming SOFRMPT-3769 …` liczy się jako pierwszy prompt (kod jest w argumentach).
- **Fałszywe trafienia regexa:** obecny `[A-Z][A-Z0-9]+-\d+` łapie też `UTF-8`, `SHA-256`, `ISO-8601`, `CVE-2024-…`.
  Dodajemy ustawienie „Prefiksy ticketów” (CSV, domyślnie puste = dowolny prefiks), a przy pustym działa krótka
  lista wykluczeń (`UTF, SHA, ISO, RFC, CVE, ES, HTTP, TLS, MD`).
- **Karta = ticket**, sesje z różnych projektów z tym samym ticketem trafiają do jednej karty (np. krs-web +
  krs-smarttv). Nazwy projektów pokazane na karcie po przecinku.
- **Wygląd karty:**
  - linia 1: kropka statusu · TICKET (klik → Jira) · pigułka statusu Jiry · projekt(y) · „x min temu”
  - linia 2: tytuł z Jiry; bez tokenu Jiry lub przed pobraniem — oczyszczony pierwszy prompt najstarszej sesji
  - linia 3: pasek etapów
  - akcje (pokazywane na hover jak obecne akcje wiersza): folder, MR, Jira, ★, menu „…”, rozwinięcie z liczbą sesji
  - rozwinięta: kompaktowe wiersze sesji (status, oczyszczony pierwszy prompt lub własna nazwa, model/kontekst,
    czas); klik w wiersz → otwiera tę sesję, prawy klik → obecne menu sesji
- **Klik w kartę (poza akcjami)** otwiera najpilniejszą sesję zadania: needs you > working > otwarta > najnowsza.
- **Karta zakończona** (stan liczony per ticket): status Jiry jest na liście „done” z ustawień albo karta jest
  ręcznie oznaczona „Mark finished” (zapisywane per ticket). Ręczne „Mark not finished” wyłącza dla tego ticketu
  automat z Jiry (opt-out per ticket, analogicznie do obecnego `finishOptOut`). **Zakończona karta, w której
  jakaś sesja jest otwarta, pracuje, czeka na mnie lub ma „check output”, wraca do Tasks**, dopóki ta sesja
  nie przestanie być aktywna (np. poprawki po code review do zadania już Accepted).
- **Sesje bez zadania kończą się jak dotąd:** ręcznie albo automatycznie, gdy ich branch zostanie zmergowany lub
  usunięty (`branchDone`). Dlatego scanner dalej czyta `gitBranch` i zostają sprawdzenia gita, ale tylko do tego
  i niewidocznie w UI. Do brancha bierzemy branch z **początku** sesji (`head.gitBranch`), nie z końca.
- **Kolejność statusów** (kropka karty, cel kliknięcia, sortowanie „Status”): needs you > working >
  check output > idle (otwarta) > not active. Kolejność z decyzji 2 to tryb „Status” i jest domyślna; przełączniki
  Recent / Project na pasku narzędzi mogą ją zmienić, a ★ zawsze zostaje na górze.
- **Jira:** jedno zapytanie pobiera `status` i `summary` (`?fields=status,summary`). Nowy ticket, którego jeszcze nie
  ma w pamięci, jest pobierany od razu (nie czeka na 30-minutowy cykl). Wyniki (status, tytuł) zapisywane w
  `state.json`, żeby tytuły były widoczne zaraz po starcie.
- **Etapy i sygnały** (z transkryptów **wszystkich** sesji karty + plików w folderze zadania). Etap karty = najwyższy
  osiągnięty; etapy przed nim nieosiągnięte pokazane jako pominięte (gate „no” pomija repro/verify):

  | Etap | Sygnał w transkrypcie | Sygnał w folderze |
  |---|---|---|
  | Brainstorm | Skill `superpowers:brainstorming` | — |
  | Repro | Skill `browser-verify` z args zaczynającym się od `repro` | `repro*.webm` |
  | Plan | Skill `superpowers:writing-plans` | — |
  | Implementacja | Skill `superpowers:executing-plans`, `superpowers:subagent-driven-development`, `pair-programming` | — |
  | Verify | Skill `browser-verify` z args `verify` | `fix*.webm` |
  | QA | Skill `browser-verify` z args `qa` | `test-case.md` |
  | Review | Skill `review-mr` | — |
  | MR | Bash z `gitlab.js mr create` | — |

  Skill liczy się zarówno jako wywołanie narzędzia `Skill` (`input.skill`, `input.args`), jak i slash-command
  użytkownika (`<command-name>/review-mr</command-name>` + `<command-args>`).
  Pasek etapów: 8 małych segmentów, pod spodem nazwa bieżącego etapu; tooltip z listą.
- **Skan etapów jest przyrostowy:** cache per plik transkryptu (rozmiar + offset ostatniego odczytu + znalezione
  etapy); czytamy tylko dopisane bajty. Transkrypty mają po kilka MB, a pełny odczyt co 2 s jest wykluczony.
- **Folder zadania:** szukamy w `~/Desktop/Opis zadan/*/` katalogu `<TICKET>`, a gdy go brak — pliku `<TICKET>.*`
  (część starszych zadań to `.txt`). Przy kilku miesiącach bierzemy najnowszy. Brak → przycisk wyszarzony.
- **MR:** bez tokenu GitLaba. Z `git remote get-url origin` budujemy adres webowy projektu i otwieramy
  `<projekt>/-/merge_requests?scope=all&state=all&search=<TICKET>`. Wynik cache'owany per folder repo.
- **Sortowanie/grupowanie z paska narzędzi** działa na karty w Tasks i na wiersze w No task (status karty = jej
  najpilniejsza sesja, recency = najnowsza sesja, project = pierwszy projekt). Obecny `sort.ts` stawia working
  przed waiting — do zmiany zgodnie z kolejnością statusów powyżej.
- **Wyszukiwarka** dopasowuje też tytuł z Jiry; karta jest widoczna, gdy pasuje ona sama lub którakolwiek jej sesja.
- **Przyklejanie — zachowanie:**
  - Bliższa krawędź = po której stronie środka monitora jest środek okna.
  - Domyślna szerokość pierwszego przyklejenia: 320 px.
  - Przy zmianie konfiguracji monitorów (odłączenie, rozdzielczość, taskbar) pasek przykleja się ponownie do tej
    samej krawędzi tego samego monitora; jeśli monitora już nie ma — do monitora głównego.
  - Przeciągnięcie paska za nagłówek odkleja go (wraca poprzedni rozmiar pod kursorem).
  - Gdy przyklejony, zmiana rozmiaru zmienia tylko szerokość; wysokość i pozycja są pilnowane.
  - Ikona przycisku wskazuje stan (przyklejony / luźny) i stronę.
- **Rezerwacja miejsca (AppBar):** przez `SHAppBarMessage` z `shell32` na HWND okna
  (`getNativeWindowHandle()`). Rekomenduję `koffi` (FFI z gotowymi binarkami, bez kompilacji). Długo żyjący proces
  PowerShell jest alternatywą, jeśli `koffi` sprawi problem z buildem. Przy odklejeniu, wyłączeniu opcji i zamknięciu
  aplikacji rejestracja AppBar musi zostać zwolniona (inaczej pas ekranu zostaje zablokowany). Jeśli AppBar okaże
  się niestabilny, opcja może trafić jako „eksperymentalna” — do zgłoszenia mi, nie do cichego pominięcia.
- **„Zawsze na wierzchu”**: dotychczasowe globalne ustawienie `alwaysOnTop` dotyczy okna luźnego; przyklejony pasek
  ma własne, domyślnie wyłączone.

## Zostawione budowniczemu

- Podział na komponenty (np. `TaskCard.vue`, `StageBar.vue`), nazwy plików i modułów czystej logiki.
- Dokładny wygląd, ikony, odstępy — w stylu obecnego UI (ciemny motyw, kolory statusów, tryb dla daltonistów).
- Migracja `state.json` (nowe pola z domyślnymi wartościami, stare pola ignorowane bez błędów).
- Testy: czysta logika (pierwszy prompt, regex/wykluczenia, grupowanie w karty, sortowanie, etapy z linii JSONL,
  wybór krawędzi i bounds przyklejenia) w Vitest, jak obecne testy w `test/`.
