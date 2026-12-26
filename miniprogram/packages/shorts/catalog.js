const { summary } = require("./shelf");

// Feed navigation and the theater share unfiltered pages. A search gets
// its own cursor so it cannot change the next drama on an upward swipe.
function catalog(library, keyword = "", category = "") {
  let pending;
  const result = {
    items: [], categories: [], hasMore: true, page: 0,
    next() {
      if (pending || !result.hasMore) return pending;
      pending = library.list({ page: result.page + 1, keyword, category }).then(batch => {
        const ids = new Set(result.items.map(item => item.id));
        const previous = ids.size;
        for (const item of batch.items) {
          if (!item.id || !item.title || ids.has(item.id)) continue;
          ids.add(item.id);
          result.items.push(summary(item));
        }
        if (batch.categories?.length) result.categories = batch.categories;
        result.hasMore = !!batch.hasMore && ids.size > previous;
        result.page++;
      }).finally(() => { pending = null; });
      return pending;
    },
  };
  return result;
}

function matches(item, term) {
  return [item.title, item.category].some(value => value && value.toLowerCase().includes(term.toLowerCase()));
}

module.exports = { catalog, matches };
