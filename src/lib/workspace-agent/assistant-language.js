/** Reply language for the contractor AI Assistant. UI chrome still follows the saved UI language. */

const SUPPORTED = new Set(["en", "es", "pl"]);

export function normalizeAssistantLanguage(value, fallback = "en") {
  const lang = String(value || "")
    .trim()
    .toLowerCase()
    .split("-")[0];
  if (SUPPORTED.has(lang)) return lang;
  const fb = String(fallback || "en")
    .trim()
    .toLowerCase()
    .split("-")[0];
  return SUPPORTED.has(fb) ? fb : "en";
}

export function detectAssistantLanguage(message, fallback = "en") {
  const text = String(message || "");
  if (!text.trim()) return normalizeAssistantLanguage(fallback);

  if (
    /[áéíóúñ¿¡]/i.test(text) ||
    /\b(c[oó]mo|como|est[aá]|calculando|horas?|aqu[ií]|hazme|mu[eé]strame|cr[eé]ame|estimado|cotizaci[oó]n|presupuesto|factura|cliente|trabajo|agenda|n[oó]mina|sin pagar|por qu[eé]|porque)\b/i.test(
      text,
    )
  ) {
    return "es";
  }
  if (/\b(zrób|faktura|klient|kosztorys|wynagrodzenie|jak|dlaczego|godzin)\b/i.test(text)) {
    return "pl";
  }
  if (/\b(how|what|why|hours?|calculat|estimate|invoice|client)\b/i.test(text)) {
    return "en";
  }
  return normalizeAssistantLanguage(fallback);
}

export function assistantMissingModelMessage(language = "en") {
  const lang = normalizeAssistantLanguage(language);
  if (lang === "es") {
    return "El asistente no tiene un modelo listo. No hay un modelo local en esta computadora y esta empresa no ha conectado su propia IA. No envié los datos de tu negocio fuera de esta computadora. Conecta tu IA en Ajustes → Conecta tu IA, o inicia el modelo local.";
  }
  if (lang === "pl") {
    return "Asystent nie ma gotowego modelu. Na tym komputerze nie działa model lokalny, a ta firma nie podłączyła własnej AI. Dane firmy nie zostały wysłane poza ten komputer. Podłącz AI w Ustawieniach albo uruchom model lokalny.";
  }
  return "The assistant does not have a model ready. No local model is running on this computer, and this company has not connected its own AI. Business data was not sent off this computer. Connect your AI in Settings → Connect your AI, or start the local model.";
}

export function assistantStarterPrompt(kind, language = "en") {
  const lang = normalizeAssistantLanguage(language);
  const prompts = {
    en: {
      estimateHours:
        "How are the hours and totals on this estimate calculated? Explain the calculator fields. Do not add services, quantities, or prices.",
      estimateScope:
        "Explain the current calculator scope on this estimate. Do not add services, quantities, or prices.",
      estimateDescription:
        "Help me clarify this work description. Do not add line items, quantities, or prices.",
      invoiceNotes:
        "Help me write invoice notes from the current line items. Do not add items or change prices.",
      leadReply: "Help me draft a reply to this lead. Do not send anything.",
      schedule: "Help me plan this week's schedule from the calendar on this page.",
      jobEstimate:
        "Explain hours and price for this job from the fields on this page. Do not invent extra services.",
      jobProposal: "Help me draft a proposal from the current job scope. Do not send it.",
      website: "Help me with this website using the current page.",
    },
    es: {
      estimateHours:
        "¿Cómo se están calculando las horas y los totales de este estimado? Explica los campos de la calculadora. No agregues servicios, cantidades ni precios.",
      estimateScope:
        "Explica el alcance actual de la calculadora en este estimado. No agregues servicios, cantidades ni precios.",
      estimateDescription:
        "Ayúdame a aclarar esta descripción del trabajo. No agregues partidas, cantidades ni precios.",
      invoiceNotes:
        "Ayúdame a redactar las notas de esta factura con las partidas actuales. No agregues partidas ni cambies precios.",
      leadReply: "Ayúdame a redactar una respuesta a este lead. No envíes nada.",
      schedule: "Ayúdame a planear la agenda de esta semana con el calendario de esta página.",
      jobEstimate:
        "Explica las horas y el precio de este trabajo con los campos de esta página. No inventes servicios extra.",
      jobProposal: "Ayúdame a redactar una propuesta con el alcance actual del trabajo. No la envíes.",
      website: "Ayúdame con este sitio usando la página actual.",
    },
    pl: {
      estimateHours:
        "Jak sa liczone godziny i sumy na tym kosztorysie? Wyjasnij pola kalkulatora. Nie dodawaj uslug, ilosci ani cen.",
      estimateScope:
        "Wyjasnij aktualny zakres kalkulatora na tym kosztorysie. Nie dodawaj uslug, ilosci ani cen.",
      estimateDescription:
        "Pomoz mi doprecyzowac opis pracy. Nie dodawaj pozycji, ilosci ani cen.",
      invoiceNotes:
        "Pomoz mi napisac notatki faktury z aktualnych pozycji. Nie dodawaj pozycji i nie zmieniaj cen.",
      leadReply: "Pomoz mi napisac odpowiedz do tego leada. Nic nie wysylaj.",
      schedule: "Pomoz mi zaplanowac tydzien na podstawie kalendarza na tej stronie.",
      jobEstimate:
        "Wyjasnij godziny i cene tej pracy z pol na tej stronie. Nie wymyslaj dodatkowych uslug.",
      jobProposal: "Pomoz mi napisac oferte z aktualnego zakresu pracy. Nie wysylaj jej.",
      website: "Pomoz mi z ta strona na podstawie biezacej strony.",
    },
  };
  return prompts[lang][kind] || prompts.en[kind] || "";
}
