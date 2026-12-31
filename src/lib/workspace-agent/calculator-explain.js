import { detectAssistantLanguage, normalizeAssistantLanguage } from "./assistant-language.js";

export function isCalculatorExplainQuestion(message) {
  const text = String(message || "").trim();
  if (!text) return false;
  const asksHow =
    /\b(how|why|what|c[oó]mo|como|por qu[eé]|porque|qu[eé]|jak|dlaczego)\b/i.test(text) ||
    /\?\s*$/.test(text);
  const aboutCalc =
    /\b(hours?|horas?|godzin\w*|calculat\w*|calculando|c[aá]lculo|calculo|calculator|calculadora|qty|quantity|cantidad|total|totales|labor|mano de obra)\b/i.test(
      text,
    );
  return asksHow && aboutCalc;
}

export function isQuestionOnlyMessage(message) {
  const text = String(message || "").trim();
  if (!text) return false;
  if (/\?\s*$/.test(text)) return true;
  return /^(how|why|what|when|where|who|c[oó]mo|como|por qu[eé]|porque|qu[eé]|cu[aá]nto|jak|dlaczego|czy)\b/i.test(
    text,
  );
}

function fieldLines(calculator, language) {
  const fields = Array.isArray(calculator?.fields) ? calculator.fields : [];
  if (!fields.length) {
    const inputs = calculator?.inputs && typeof calculator.inputs === "object" ? calculator.inputs : {};
    return Object.entries(inputs)
      .filter(([, value]) => value !== "" && value != null)
      .slice(0, 16)
      .map(([key, value]) => `• ${key}: ${value}`);
  }
  return fields.slice(0, 20).map((field) => {
    const label = String(field?.label || field?.key || "").trim() || "field";
    const value = field?.value;
    const shown = value === "" || value == null ? (language === "es" ? "(vacío)" : language === "pl" ? "(puste)" : "(blank)") : String(value);
    return `• ${label}: ${shown}`;
  });
}

function laborLines(calculator, language) {
  const rows = Array.isArray(calculator?.laborRows) ? calculator.laborRows : [];
  if (!rows.length) return [];
  const hourWord = language === "es" ? "h" : "h";
  return rows.slice(0, 8).map((row) => {
    const name = String(row?.name || "Labor").trim();
    const qty = row?.qty;
    return `• ${name}: ${qty} ${hourWord}`;
  });
}

export function explainCalculatorFromSnapshot({ message, snapshot, language = "en" }) {
  if (!isCalculatorExplainQuestion(message)) return null;

  const spoken = detectAssistantLanguage(message, language);
  const calculator =
    snapshot?.calculator && typeof snapshot.calculator === "object"
      ? snapshot.calculator
      : snapshot && (snapshot.tradeKey || snapshot.fields || snapshot.inputs)
        ? snapshot
        : null;

  const trade = String(calculator?.tradeLabel || calculator?.tradeKey || "").trim();
  const hours = calculator?.laborHours;
  const fields = fieldLines(calculator, spoken);
  const labor = laborLines(calculator, spoken);
  const lineCount = Array.isArray(snapshot?.editor?.lineItems)
    ? snapshot.editor.lineItems.filter((row) => String(row?.description || row?.label || "").trim()).length
    : Array.isArray(calculator?.services)
      ? calculator.services.length
      : 0;

  if (spoken === "es") {
    const parts = [
      "Las horas de este estimado salen de la calculadora de esta página, no de servicios extra.",
      trade ? `Oficio actual: ${trade}.` : "Elige un oficio en la calculadora para ver sus campos.",
      fields.length
        ? `Campos que usa el cálculo:\n${fields.join("\n")}`
        : "Aún no hay campos de calculadora en esta pantalla. Abre Nuevo estimado y elige el oficio.",
      hours != null && hours !== ""
        ? `Horas de mano de obra que muestra el cálculo: ${hours}.`
        : "Pulsa Calcular cotización para ver las horas con estos campos.",
      labor.length ? `Partidas de mano de obra ya calculadas:\n${labor.join("\n")}` : "",
      lineCount
        ? `Hay ${lineCount} partida(s) en el estimado. No agregué servicios, cantidades ni precios.`
        : "No agregué servicios, cantidades ni precios.",
    ];
    return parts.filter(Boolean).join("\n\n");
  }

  if (spoken === "pl") {
    const parts = [
      "Godziny na tym kosztorysie pochodza z kalkulatora na tej stronie, nie z dodatkowych uslug.",
      trade ? `Aktualna branza: ${trade}.` : "Wybierz branze w kalkulatorze, zeby zobaczyc pola.",
      fields.length
        ? `Pola uzywane w wyliczeniu:\n${fields.join("\n")}`
        : "Na tym ekranie nie ma jeszcze pol kalkulatora. Otworz nowy kosztorys i wybierz branze.",
      hours != null && hours !== ""
        ? `Godziny robocizny z wyliczenia: ${hours}.`
        : "Nacisnij oblicz wycene, zeby zobaczyc godziny z tych pol.",
      labor.length ? `Juz policzone pozycje robocizny:\n${labor.join("\n")}` : "",
      "Nie dodalem uslug, ilosci ani cen.",
    ];
    return parts.filter(Boolean).join("\n\n");
  }

  const parts = [
    "Hours on this estimate come from the calculator on this page. They are not extra invented services.",
    trade ? `Current trade: ${trade}.` : "Choose a trade in the calculator to see its fields.",
    fields.length
      ? `Fields used for the calculation:\n${fields.join("\n")}`
      : "This screen does not have calculator fields yet. Open New Estimate and choose the trade.",
    hours != null && hours !== ""
      ? `Labor hours currently shown: ${hours}.`
      : "Press Calculate quote to show hours from these fields.",
    labor.length ? `Labor rows already calculated:\n${labor.join("\n")}` : "",
    lineCount
      ? `This estimate currently has ${lineCount} line item(s). I did not add services, quantities, or prices.`
      : "I did not add services, quantities, or prices.",
  ];
  return parts.filter(Boolean).join("\n\n");
}

export function calculatorContextBlock(snapshot, language = "en") {
  const calculator = snapshot?.calculator;
  if (!calculator || typeof calculator !== "object") return "";
  const lang = normalizeAssistantLanguage(language);
  const fields = fieldLines(calculator, lang).join("\n");
  return [
    "Current estimate calculator (explain these fields; never add line items unless the user explicitly asks to create or apply):",
    calculator.tradeLabel || calculator.tradeKey ? `Trade: ${calculator.tradeLabel || calculator.tradeKey}` : "",
    calculator.laborHours != null ? `Labor hours: ${calculator.laborHours}` : "",
    fields,
  ]
    .filter(Boolean)
    .join("\n");
}
