const profanity = /\b(?:fuck(?:er|ers|ing|ed|s)?|motherfuck(?:er|ers|ing)|shit(?:ty|head|heads)?|bitch(?:es)?|asshole(?:s)?|bastard(?:s)?|cunt(?:s)?|dickhead(?:s)?|nigg(?:er|a)s?|faggot(?:s)?|retard(?:ed|s)?)\b/i;
const abuse = /\b(?:kill yourself|go die|you should die|i (?:will|(?:am|'m) going to) kill you|(?:you are|you're) (?:an? )?(?:idiot|moron|stupid|worthless|loser)|kys)\b/i;

export function locallyBlocked(text: string): boolean {
  const normalized = text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ');
  return profanity.test(normalized) || abuse.test(normalized);
}

export function safeDisplayName(name: string): string {
  return locallyBlocked(name) ? 'Cricket Fan' : name;
}
