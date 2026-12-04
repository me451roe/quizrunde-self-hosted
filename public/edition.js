export const templates = {
  standard: { name: 'Standard', symbol: '◆' },
  christmas: { name: 'Christmas Spark', symbol: '✦' },
  summer: { name: 'Summer Club', symbol: '☀' },
};
export const isTemplate = name => typeof name === 'string' && Object.hasOwn(templates, name);
