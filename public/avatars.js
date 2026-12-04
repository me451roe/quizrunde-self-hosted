export const avatarChoices = [
  ['reindeer', '🦌'], ['penguin', '🐧'], ['bear', '🐻‍❄️'], ['fox', '🦊'],
  ['owl', '🦉'], ['santa', '🎅'], ['snowman', '⛄'], ['cookie', '🍪'],
  ['robot', '🤖'], ['unicorn', '🦄'], ['plane', '✈️'], ['star', '🌟'],
  ['bunny', '🐰'], ['kitten', '🐱'], ['panda', '🐼'], ['koala', '🐨'],
  ['seal', '🦭'], ['otter', '🦦'],
];
export const avatarIds = avatarChoices.map(([id]) => id);
export function avatarMarkup(id) {
  const safeId = avatarIds.includes(id) ? id : 'star';
  return `<img class="avatar-image" src="/avatars/${safeId}.svg" alt="" width="100" height="100" decoding="async" draggable="false">`;
}
// Kept for integrations that use the textual representation.
export function avatarEmoji(id) { return avatarChoices.find(item => item[0] === id)?.[1] || '🌟'; }
