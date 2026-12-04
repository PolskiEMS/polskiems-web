import { Resend } from "resend";

type SendInquiryEmailData = {
  companyEmail: string;
  companyName: string;
  customerName: string;
  customerCompany?: string | null;
  customerEmail: string;
  customerPhone?: string | null;
  serviceType: string;
  quantity?: string | null;
  deadline?: string | null;
  hasDocumentation: boolean;
  message: string;
  attachmentName?: string | null;
  attachmentType?: string | null;
  attachmentContent?: string | null;
};

function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    throw new Error("Brak RESEND_API_KEY");
  }

  return new Resend(apiKey);
}

type MailPayload = Parameters<Resend["emails"]["send"]>[0];

async function sendEmail(payload: Pick<MailPayload, "to" | "subject" | "attachments"> & { html: string }) {
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!from) {
    throw new Error("Brak RESEND_FROM_EMAIL: ustaw adres w domenie zweryfikowanej w Resend.");
  }

  const address = from.match(/<([^<>]+)>\s*$/)?.[1]?.trim() ?? from;
  if (/@(?:[^@]+\.)?resend\.dev$/i.test(address)) {
    throw new Error("RESEND_FROM_EMAIL nie może używać testowej domeny resend.dev.");
  }

  const { data, error } = await getResendClient().emails.send({ ...payload, from });
  if (error) {
    throw new Error(`Resend odrzucił wiadomość (${error.name}): ${error.message}`);
  }
  if (!data?.id) {
    throw new Error("Resend nie zwrócił identyfikatora przyjętej wiadomości.");
  }
  return data;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export async function sendInquiryEmail(data: SendInquiryEmailData) {
  const clientLabel = data.customerCompany || data.customerName;

  return sendEmail({
    to: data.companyEmail,
    subject: `Nowe zapytanie ofertowe z PolskiEMS - ${clientLabel}`,
    attachments: data.attachmentContent && data.attachmentName ? [
      {
        filename: data.attachmentName,
        content: data.attachmentContent,
        contentType: data.attachmentType || undefined,
      },
    ] : undefined,
    html: `
      <h2>Nowe zapytanie ofertowe z PolskiEMS</h2>
      <p>Ten lead został przekazany po weryfikacji przez zespół PolskiEMS. Prosimy o bezpośredni kontakt z klientem.</p>

      <h3>Dane klienta</h3>
      <p><strong>Imię i nazwisko:</strong> ${escapeHtml(data.customerName)}</p>
      <p><strong>Firma klienta:</strong> ${escapeHtml(data.customerCompany || "-")}</p>
      <p><strong>Email:</strong> ${escapeHtml(data.customerEmail)}</p>
      <p><strong>Telefon:</strong> ${escapeHtml(data.customerPhone || "-")}</p>

      <hr />

      <h3>Zakres zapytania</h3>
      <p><strong>Typ usługi:</strong> ${escapeHtml(data.serviceType)}</p>
      <p><strong>Liczba sztuk / skala produkcji:</strong> ${escapeHtml(data.quantity || "-")}</p>
      <p><strong>Termin realizacji:</strong> ${escapeHtml(data.deadline || "-")}</p>
      <p><strong>Dokumentacja techniczna:</strong> ${data.hasDocumentation ? "Tak" : "Nie / w przygotowaniu"}</p>
      <p><strong>Załącznik:</strong> ${escapeHtml(data.attachmentName || "Brak załącznika")}</p>

      <hr />

      <p><strong>Opis projektu:</strong></p>
      <p>${escapeHtml(data.message).replace(/\n/g, "<br />")}</p>

      <p>Prosimy o kontakt bezpośrednio z klientem i przygotowanie wyceny zgodnie z przesłanymi informacjami.</p>
    `,
  });
}

type SendMonthlyReportEmailData = {
  companyEmail: string;
  companyName: string;
  periodLabel: string;
  pdfBase64: string;
};

export async function sendMonthlyReportEmail(data: SendMonthlyReportEmailData) {
  return sendEmail({
    to: data.companyEmail,
    subject: `Miesięczny raport PDF – ${data.companyName}`,
    html: `
      <h2>Miesięczny raport PolskiEMS</h2>
      <p>Firma: <strong>${escapeHtml(data.companyName)}</strong></p>
      <p>Zakres: ${escapeHtml(data.periodLabel)}</p>
      <p>W załączniku znajdziesz raport PDF.</p>
    `,
    attachments: [
      {
        filename: `raport-${data.companyName.replace(/\s+/g, "-").toLowerCase()}.pdf`,
        content: data.pdfBase64,
      },
    ],
  });
}
