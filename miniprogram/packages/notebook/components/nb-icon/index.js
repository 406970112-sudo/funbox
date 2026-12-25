const NAMES = ['document', 'book', 'checklist', 'tag', 'lock', 'unlock', 'star', 'share', 'edit', 'search', 'filter', 'plus', 'close', 'chevron', 'chevron-down', 'more', 'pin', 'trash', 'key', 'check', 'user', 'refresh'];
const TONES = ['default', 'primary', 'white', 'coral'];
const SHAPE_TONES = { document: 'inherit', checklist: 'inherit', lock: 'inherit', unlock: 'inherit', star: 'gold', pin: 'solid' };
const DEFAULT_INK = '#52657f';
Component({
  properties: {
    name: { type: String, value: 'document' },
    tone: { type: String, value: 'default' },
    color: { type: String, value: DEFAULT_INK },
    size: { type: Number, value: 40 },
  },
  data: { source: '/packages/notebook/assets/outline/document-default.png', displaySize: 40, shape: '', ink: DEFAULT_INK },
  observers: {
    color(value) {
      this.setData({ ink: /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_INK });
    },
    'name, tone, size': function(name, tone, size) {
      const safeName = NAMES.includes(name) ? name : 'document';
      const safeTone = TONES.includes(tone) ? tone : 'default';
      const shape = tone && SHAPE_TONES[name] === tone ? name : '';
      this.setData({
        shape,
        source: shape ? '' : `/packages/notebook/assets/outline/${safeName}-${safeTone}.png`,
        displaySize: Number.isFinite(size) && size > 0 ? size : 40,
      });
    },
  },
});
