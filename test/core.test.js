const test = require('node:test'), assert = require('node:assert');
const c = require('../src/core');
// Вымышленные тексты только для проверки разбора
const uk = `Преамбула кодекса
Статья 12.7. Угон
Статья 12.8. Хранение
Глава XII. Собственность
Статья 12.7. Угон
Завладение чужим транспортным средством.
Наказание: 3 года.
Статья 12.8. Хранение
ч. 1 Хранение запрещённых предметов.
ч. 2 То же в крупном размере.
Статья 12.8.1 Особый случай
Текст.`;
const dk = `1. Общие положения
1.1 Водитель обязан иметь права.
1.2 Скорость в городе 60.
Пояснение к скорости.
12. Стоянка
12.8 Запрещена стоянка на тротуаре.`;
const zk = `Статья 5. Обыск
5.1. Обыск проводится с ордером.
5.1.1. Ордер выдаёт судья.
5.2. Исключения.
Статья 6. Арест
Текст.`;
const ix = c.buildIndex([
  { id: 'a', title: 'Уголовный кодекс', abbr: 'УК', raw: uk },
  { id: 'b', title: 'Дорожный кодекс', abbr: 'ДК', raw: dk },
  { id: 'c', title: 'Закон о полиции', abbr: '', raw: zk }]);

test('оглавление не дублирует статьи', () => {
  const a = c.parseLaw(uk);
  assert.deepEqual(a.filter(x => x.num).map(x => x.num), ['12.7', '12.8', '12.8.1']);
  assert.match(a.find(x => x.num === '12.8').body, /ч\. 2/);
});
test('нумерация без слова «Статья»', () => {
  assert.deepEqual(c.parseLaw(dk).filter(x => x.num).map(x => x.num), ['1.1', '1.2', '12.8']);
});
test('номер ищется во всех кодексах, а с указанием кодекса только в нём', () => {
  assert.equal(c.lookup(ix, 'что значит статья 12.8').hits.length, 2);
  assert.deepEqual(c.lookup(ix, '12.8 ук').hits.map(h => h.docId), ['a']);
  assert.deepEqual(c.lookup(ix, 'статья 12.8 дорожного кодекса').hits.map(h => h.docId), ['b']);
});
test('пункт внутри статьи', () => {
  const h = c.lookup(ix, 'что значит 5.1').hits[0];
  assert.equal(h.parent, '5');
  assert.match(h.body, /ордером[\s\S]*судья/);
  assert.doesNotMatch(h.body, /Исключения/);
});
test('несуществующая статья', () => assert.deepEqual(c.lookup(ix, 'статья 99.9').missing, ['99.9']));
test('целое число без слова «статья» не считается ссылкой', () => assert.deepEqual(c.refNumbers('у меня 3 звезды'), []));
test('поиск с другим окончанием', () => {
  assert.equal(c.search(ix, 'транспортные средства')[0].num, '12.7');
  assert.equal(c.search(ix, 'угона')[0].num, '12.7');
});
test('сокращения', () => {
  assert.equal(c.makeAbbr('Уголовно-процессуальный кодекс штата'), 'УПК');
  assert.equal(c.makeAbbr('Закон о полиции'), '');
});
test('номера из распознанной речи', () => {
  const ref = s => c.refNumbers(c.fixSpeech(s));
  assert.deepEqual(ref('Что значит статье 12-8.'), ['12.8']);
  assert.deepEqual(ref('что значит статья 12 8'), ['12.8']);
  assert.deepEqual(ref('В статии 10.4 точья 1 уголовного кодекса.'), ['10.4.1']);
  assert.deepEqual(ref('статья 12 точка восемь'), ['12.8']);
  assert.deepEqual(ref('статья 12.8 часть 2'), ['12.8']);
});
