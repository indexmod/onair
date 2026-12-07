import {clockIn, isReserved, isSchedule, programAt} from '../docs/schedule.mjs';

const find = id => document.getElementById(id);
const form = find('form');
const dialog = find('slot');
const status = find('status');
let schedule, clock, selected, lastMark;

function time() {
  return clock(Date.now());
}

function label(hour) {
  return String(hour).padStart(2, '0') + ':00';
}

function render() {
  if (!schedule) return;
  const {date, hour} = time();
  lastMark = date + ':' + hour;
  const root = find('hours');
  const fragment = document.createDocumentFragment();
  schedule.hours.forEach((slot, index) => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    const fields = [label(index), programAt(schedule, index).topic || '—', slot.author];
    fields.push(isReserved(slot, date) ? 'Booked' : 'Free');
    button.type = 'button';
    button.textContent = fields.filter(Boolean).join(' · ');
    if (hour === index) button.setAttribute('aria-current', 'time');
    button.onclick = () => open(index);
    row.append(button);
    fragment.append(row);
  });
  const focused = [...root.querySelectorAll('button')].indexOf(document.activeElement);
  root.replaceChildren(fragment);
  if (focused >= 0) root.querySelectorAll('button')[focused].focus({preventScroll: true});
}

function load(value) {
  if (!isSchedule(value)) throw Error('Invalid schedule.');
  const nextClock = clockIn(value.timezone);
  schedule = value;
  clock = nextClock;
  render();
  find('export').disabled = false;
}

function open(hour) {
  selected = hour;
  const slot = schedule.hours[hour];
  find('hour').textContent = label(hour);
  for (const name of ['topic', 'author', 'url', 'start']) {
    form.elements[name].value = slot[name] ?? (name === 'start' ? 0 : '');
  }
  form.elements.status.value = isReserved(slot, time().date) ? 'booked' : 'free';
  find('slot-error').textContent = '';
  dialog.showModal();
}

function save(slot) {
  schedule.hours[selected] = slot;
  dialog.close();
  render();
  status.textContent = 'Changes saved in this editor.';
}

form.onsubmit = event => {
  if (event.submitter?.value === 'cancel') return;
  event.preventDefault();
  const values = new FormData(form);
  const url = values.get('url').trim();
  if (url && !url.startsWith('https://')) {
    find('slot-error').textContent = 'Enter an HTTPS source URL.';
    return;
  }
  save({
    topic: values.get('topic').trim(),
    author: values.get('author').trim(),
    url,
    start: Number(values.get('start')),
    reservedOn: values.get('status') === 'booked' ? time().date : ''
  });
};

find('clear').onclick = () => save({topic: '', author: '', url: '', start: 0, reservedOn: ''});

find('import').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    load(JSON.parse(await file.text()));
    status.textContent = '';
  } catch {
    status.textContent = 'Could not open this schedule.';
  }
};

find('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(schedule, null, 2) + '\n'], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'schedule.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

fetch('../docs/schedule.json', {cache: 'no-cache'}).then(response => {
  if (!response.ok) throw Error();
  return response.json();
}).then(load).catch(() => { status.textContent = 'Open schedule.json to start editing.'; });

setInterval(() => {
  if (!schedule) return;
  const {date, hour} = time();
  if (lastMark !== date + ':' + hour) render();
}, 1000);
