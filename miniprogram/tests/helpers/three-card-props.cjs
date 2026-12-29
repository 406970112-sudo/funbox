// 两个牌桌控制器驱动同一个原生组件，保留真实的生命周期和回合时钟。
let definition;
global.Component = component => { definition = component; };
require("../../components/fb-prop-stage/index");
delete global.Component;

module.exports = function attachProps(t, page) {
  wx.getWindowInfo = () => ({ windowWidth: 390, windowHeight: 740 });
  wx.request = opts => opts.success({statusCode: 200, data: {
    props: [{ id: "tomato", usePrice: 1 }], balance: 20
  }});
  const stage = {
    ...definition.methods, data: structuredClone(definition.data),
    setData(patch, done) { Object.assign(this.data, patch); done?.(); },
  };
  definition.lifetimes.attached.call(stage);
  page.selectComponent = key => key === "#propStage" ? stage : null;
  t.after(() => definition.lifetimes.detached.call(stage));
  return stage;
};
