// A navigation can be revoked while several business requests are in flight.
// Ignore late responses using the controller's generation, even after abort().
async function trackTask(page, start) {
  const tasks = page._accessTasks || (page._accessTasks = new Set());
  let task;
  try {
    return await start(value => {
      task = value;
      if (task) tasks.add(task);
    });
  } finally {
    tasks.delete(task);
  }
}

function cancelTasks(page) {
  const tasks = page._accessTasks;
  if (!tasks) return;
  page._accessTasks = null;
  for (const task of tasks) {
    try { task.abort?.(); } catch { /* completion may already be queued */ }
  }
  tasks.clear();
}

function resetView(page, initial) {
  // setData merges patches. Also clear fields added by later business responses.
  const patch = { ...initial };
  for (const key of Object.keys(page.data)) {
    if (["tpl", "tplReady", "tplMessage"].includes(key) || Object.hasOwnProperty.call(initial, key)) continue;
    patch[key] = null;
  }
  page.setData(patch);
}

module.exports = { trackTask, cancelTasks, resetView };
