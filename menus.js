const menus = [
  ['Monday', 'anda curry, 8 roti, 8 parathe aur matar pulao'],
  ['Tuesday', 'chole, 8 roti, 8 parathe aur chawal'],
  ['Wednesday', 'chicken curry, 8 roti, 8 parathe aur chawal'],
  ['Thursday', 'soya gravy, anda bhurji, 8 roti, 8 parathe aur matar pulao'],
  ['Friday', 'paneer curry, 8 roti, 8 parathe aur chawal'],
  ['Saturday', 'chicken tehri aur 15 aloo parathe'],
];

function mealFor(index, edits = {}, servings = {}) {
  const { meal = menus[index][1], video = '', prep = '' } = edits[index] ?? {};
  const counts = { roti: servings.roti, parathe: servings.paratha, paratha: servings.paratha };
  const used = new Set();
  let adjusted = meal.replace(/\b\d+\s+(roti(?:s|yaan)?|(?:aloo\s+)?parath(?:e|a|as))\b/gi, (match, name) => {
    const key = name.toLowerCase().startsWith('roti') ? 'roti' : 'paratha';
    if (counts[key] == null) return match;
    used.add(key);
    const kind = name.toLowerCase().startsWith('aloo ') ? 'aloo ' : '';
    const label = key === 'roti' ? 'roti' : kind + (counts[key] === 1 ? 'paratha' : 'parathe');
    return counts[key] + ' ' + label;
  });
  for (const [key, label] of [['roti', 'roti'], ['paratha', servings.paratha === 1 ? 'paratha' : 'parathe']]) {
    if (servings[key] != null && !used.has(key)) adjusted += ', ' + servings[key] + ' ' + label;
  }
  return { meal: adjusted, video, prep };
}

function draftFor(index, edits = {}, servings = {}) {
  const { meal, video, prep } = mealFor(index, edits, servings);
  return 'Bhaiya! Kal lunch aur dinner ke liye ' + meal + ' bana dijiye. Thank you!' +
    (prep ? '\n\nPrep: ' + prep : '') + (video ? '\n\nRecipe video: ' + video : '');
}

function isYouTubeLink(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname) &&
      (url.hostname === 'youtu.be' ? /^\/[\w-]+$/.test(url.pathname) :
        (/^\/(shorts|live|embed)\/[\w-]+$/.test(url.pathname) ||
          (url.pathname === '/watch' && /^[\w-]+$/.test(url.searchParams.get('v') ?? ''))));
  } catch {
    return false;
  }
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function keyFor(date) {
  const pad = n => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function dateFor(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function upcomingMeal(now = new Date()) {
  const tomorrow = addDays(now, 1);
  return tomorrow.getDay() === 0 ? addDays(tomorrow, 1) : tomorrow;
}

function upcomingDate(index, now = new Date()) {
  const tomorrow = addDays(now, 1);
  return addDays(tomorrow, (index + 1 - tomorrow.getDay() + 7) % 7);
}

function reminderDates(now, days, skipped = {}) {
  const result = [];
  for (let offset = 0; offset < days; offset += 1) {
    const reminder = addDays(now, offset);
    reminder.setHours(23, 0, 0, 0);
    const mealDate = addDays(reminder, 1);
    const key = keyFor(mealDate);
    if (reminder > now && mealDate.getDay() !== 0 && !skipped[key]) {
      result.push({ key, index: mealDate.getDay() - 1, timestamp: reminder.getTime() });
    }
  }
  return result;
}

module.exports = { menus, mealFor, draftFor, isYouTubeLink, keyFor, dateFor, upcomingMeal, upcomingDate, addDays, reminderDates };
