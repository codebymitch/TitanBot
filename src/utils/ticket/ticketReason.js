export function formatTicketReason(reason) {
  const text = String(reason ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return 'No reason provided';

  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n\n');
}

export default formatTicketReason;
