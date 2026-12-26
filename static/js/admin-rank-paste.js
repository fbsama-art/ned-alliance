(function () {
  function parseRankPaste(text) {
    var rows = [];
    String(text || "")
      .split(/\r?\n/)
      .forEach(function (line) {
        var trimmed = line.trim();
        if (!trimmed || rows.length >= 20) return;
        var numbered = trimmed.match(/^(\d{1,2})(?:\s*[.)])?\s*(.+?)\s*:\s*(.+)$/);
        var plain = numbered ? null : trimmed.match(/^(.+?)\s*:\s*(.+)$/);
        var name;
        var score;
        if (numbered) {
          name = numbered[2].trim().slice(0, 40);
          score = numbered[3].trim().slice(0, 24);
        } else if (plain) {
          name = plain[1].trim().slice(0, 40);
          score = plain[2].trim().slice(0, 24);
        } else {
          return;
        }
        if (!name) return;
        rows.push({ place: rows.length + 1, name: name, score: score });
      });
    return rows;
  }

  function fillSelected(text) {
    var select = document.querySelector("[data-board-select]");
    var status = document.querySelector("[data-paste-status]");
    if (!select) return;
    var rows = parseRankPaste(text);
    if (!rows.length) {
      if (status) status.textContent = "";
      return;
    }
    var board = select.value;
    var panel = document.querySelector('[data-rank-panel="' + board + '"]');
    if (!panel) return;
    for (var place = 1; place <= 20; place += 1) {
      var nameInput = panel.querySelector('[name="' + board + "-name-" + place + '"]');
      var scoreInput = panel.querySelector('[name="' + board + "-score-" + place + '"]');
      if (nameInput) nameInput.value = "";
      if (scoreInput) scoreInput.value = "";
    }
    rows.forEach(function (row) {
      var nameInput = panel.querySelector('[name="' + board + "-name-" + row.place + '"]');
      var scoreInput = panel.querySelector('[name="' + board + "-score-" + row.place + '"]');
      if (nameInput) nameInput.value = row.name;
      if (scoreInput) scoreInput.value = row.score;
    });
    if (status) {
      status.textContent = "The selected list is filled from the paste. Save rankings to keep it.";
    }
  }

  var area = document.querySelector("[data-rank-paste]");
  if (!area) return;
  area.addEventListener("paste", function () {
    window.setTimeout(function () {
      fillSelected(area.value);
    }, 0);
  });
  area.addEventListener("input", function () {
    fillSelected(area.value);
  });
})();
