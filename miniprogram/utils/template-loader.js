// Each instance belongs to one currently visible page or panel.
// fetchTemplate may return a promise or { promise, abort }. It must not draw UI.
function createTemplateLoader({ fetchTemplate, render, clear, isCurrent = () => true }) {
  let active = null;

  function stop(reason = "inactive") {
    const previous = active;
    active = null;
    clear(reason);
    if (previous && previous.abort) previous.abort();
  }

  function apply(status, data) {
    if (status !== "visible" || !isCurrent()) {
      stop(status === "visible" ? "inactive" : status);
      return;
    }
    if (active) return active.promise;
    const load = {};
    active = load;
    const current = () => active === load && isCurrent();
    try {
      const task = fetchTemplate(current, data);
      if (task && typeof task.abort === "function") load.abort = () => task.abort();
      load.promise = Promise.resolve(task && task.promise || task).then(spec => {
        load.abort = null;
        if (current()) return render(spec);
        if (active === load) stop();
      }).catch(() => {
        if (active === load) stop("load-failed");
      });
      return load.promise;
    } catch {
      if (active === load) stop("load-failed");
    }
  }
  return { apply, stop };
}

if (typeof module !== "undefined") module.exports = { createTemplateLoader };
