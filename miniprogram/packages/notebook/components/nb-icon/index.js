const FALLBACKS = {
  document: '文', book: '册', checklist: '☑', tag: '#', lock: '锁', unlock: '开', star: '☆',
  share: '享', edit: '编', search: '搜', filter: '筛', plus: '＋', close: '×', chevron: '›',
  'chevron-down': '⌄', more: '…', pin: '顶', trash: '删', key: '密', check: '✓', user: '人', refresh: '↻',
};
const TONES = { default: '#52657f', primary: '#2458ff', white: '#ffffff', coral: '#f47458' };
const SHAPE_TONES = { document: 'inherit', checklist: 'inherit', lock: 'inherit', unlock: 'inherit', star: 'gold', pin: 'solid' };
const DEFAULT_INK = TONES.default;
Component({
  properties: {
    name: { type: String, value: 'document' },
    tone: { type: String, value: 'default' },
    color: { type: String, value: DEFAULT_INK },
    size: { type: Number, value: 40 },
  },
  data: {
    source: 'notebook/document-default.png', fallback: FALLBACKS.document, fallbackInk: DEFAULT_INK,
    displaySize: 40, shape: '', ink: DEFAULT_INK,
  },
  observers: {
    color(value) {
      this.setData({ ink: /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_INK });
    },
    'name, tone, size': function(name, tone, size) {
      const safeName = Object.prototype.hasOwnProperty.call(FALLBACKS, name) ? name : 'document';
      const safeTone = Object.prototype.hasOwnProperty.call(TONES, tone) ? tone : 'default';
      const shape = tone && SHAPE_TONES[safeName] === tone ? safeName : '';
      this.setData({
        shape,
        source: shape ? '' : `notebook/${safeName}-${safeTone}.png`,
        fallback: FALLBACKS[safeName],
        fallbackInk: TONES[safeTone],
        displaySize: Number.isFinite(size) && size > 0 ? size : 40,
      });
    },
  },
});
