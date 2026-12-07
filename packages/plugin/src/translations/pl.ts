import type { en } from './en.js'

export const pl: typeof en = {
  pluginVisualEditor: {
    addBlock: 'Dodaj blok',
    addBlockAbove: 'Dodaj blok powyżej',
    addBlockBelow: 'Dodaj blok poniżej',
    blockActionFailed: 'Operacja na bloku nie powiodła się: {{reason}}',
    diagConnectionOk: 'Strona odpowiedziała (SDK {{version}}).',
    diagConnectionPending: 'Czekam na odpowiedź strony…',
    diagConnectionTimeout:
      'Strona nie odpowiedziała. Wyrenderuj <VisualEditing serverURL="{{adminOrigin}}" /> na podglądanej stronie ({{previewOrigin}}). serverURL musi być dokładnie originem tego panelu: SDK bez słowa ignoruje wiadomości z każdego innego originu.',
    diagDraftOff:
      'Strona renderuje opublikowaną treść, więc zmiany pojawią się dopiero po publikacji. Włącz draft mode w trasie podglądu i przekaż draft do <VisualEditing />.',
    diagDraftUnknown:
      'Strona nie podaje, czy renderuje wersje robocze. Przekaż draft do <VisualEditing />, aby to sprawdzić.',
    diagnostics: 'Diagnostyka',
    diagnosticsTitle: 'Konfiguracja edytora wizualnego',
    diagnosticsTooltip: 'Dlaczego strona może nie być edytowalna',
    diagProtocolMismatch:
      'Panel ({{admin}}) i strona ({{page}}) używają różnych wersji protokołu, więc strona zostaje tylko do odczytu. Zainstaluj tę samą wersję wszystkich trzech pakietów.',
    diagRegionsNone:
      'Strona nie oznacza żadnych edytowalnych regionów. Oznacz pola przez payloadEditable(path), pveAttr.field(path) lub atrybut data-pve-field, wewnątrz zakresu dokumentu: payloadEditable.scope(…), pveAttr.scope(…) lub data-pve-scope.',
    diagRegionsOk: 'Edytowalne regiony tego dokumentu na stronie: {{count}}.',
    diagRegionsOtherDoc:
      'Strona oznacza regiony ({{count}}), ale żaden nie należy do tego dokumentu. Sprawdź kolekcję, global i id, które strona przekazuje do payloadEditable.scope(…) lub pveAttr.scope(…) albo wpisuje w data-pve-scope.',
    diagRegionsUnknown: 'Włącz edycję na stronie, aby wyszukać edytowalne regiony.',
    diagVersionMismatch:
      'Wersje pakietów się różnią: panel {{admin}}, strona {{page}}. Trzymaj wszystkie trzy pakiety na tej samej wersji.',
    dragToReorder: 'Przeciągnij, aby zmienić kolejność',
    duplicateBlock: 'Duplikuj blok',
    editBlock: 'Edytuj blok',
    editingOnPage: 'Edycja na stronie',
    editModeTooltip: 'Podświetlaj i edytuj oznaczone fragmenty strony',
    editOnPage: 'Edytuj na stronie',
    errorDisabled: 'Ta operacja na blokach jest wyłączona dla tego dokumentu.',
    errorInvalidMove: 'Nie można przenieść bloku w to miejsce.',
    errorNotAllowed: 'Nie masz uprawnień do edycji tego dokumentu.',
    errorUnexpected: 'nieoczekiwany błąd.',
    errorUnknownField: 'Strona wskazuje pole, którego ten dokument nie ma.',
    errorUnknownRow: 'Ten blok już nie istnieje — strona może być nieaktualna.',
    exit: 'Wyjdź',
    hideLayout: 'Ukryj układ',
    historyStepFailed: 'Tej zmiany nie da się już cofnąć — blok, którego dotyczyła, zniknął. Została pominięta.',
    loadFailed: 'Edytor wizualny nie mógł wczytać tego dokumentu.',
    openStandardView: 'Otwórz go w standardowym widoku edycji',
    openVisualEditor: 'Otwórz edytor wizualny',
    openVisualEditorTooltip: 'Otwórz pełnoekranowy edytor wizualny',
    outlineAll: 'Pokaż obrysy',
    outlineAllTooltip: 'Obrysuj wszystkie edytowalne obszary na stronie',
    previewIsPublished: 'Podgląd pokazuje opublikowaną treść — zmiany będą widoczne po publikacji',
    redo: 'Ponów',
    removeBlock: 'Usuń blok',
    removeBlockConfirm: 'Czy na pewno chcesz usunąć ten blok: {{label}}?',
    showInLayout: 'Pokaż w układzie',
    showLayout: 'Pokaż układ',
    undo: 'Cofnij',
    waitingForPage: 'Czekam na połączenie ze stroną…',
  },
}
