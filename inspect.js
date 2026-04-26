var info = {};
var editables = document.querySelectorAll('[contenteditable="true"]');
info.editables = [];
editables.forEach(function(e) {
  info.editables.push({
    tag: e.tagName,
    cls: (e.className || "").slice(0, 100),
    parent: (e.parentElement.className || "").slice(0, 80)
  });
});
var imgs = document.querySelectorAll("img");
info.images = [];
imgs.forEach(function(i) {
  if (i.width > 50) {
    info.images.push({
      src: (i.src || "").slice(0, 120),
      w: i.width,
      h: i.height,
      cls: (i.className || "").slice(0, 60),
      parentCls: i.closest("[class]") ? i.closest("[class]").className.slice(0, 80) : ""
    });
  }
});
var btns = document.querySelectorAll("button");
info.sendButtons = [];
btns.forEach(function(b) {
  var label = b.getAttribute("aria-label") || b.textContent || "";
  if (/send|submit/i.test(label)) {
    info.sendButtons.push({
      ariaLabel: b.getAttribute("aria-label"),
      cls: (b.className || "").slice(0, 80),
      disabled: b.disabled
    });
  }
});
var allEls = document.querySelectorAll("*");
info.messageHints = [];
allEls.forEach(function(el) {
  if (el.dataset && Object.keys(el.dataset).length > 0) {
    var keys = Object.keys(el.dataset).join(",");
    if (/message|content|author|turn|response/i.test(keys)) {
      info.messageHints.push({
        tag: el.tagName,
        cls: (el.className || "").slice(0, 80),
        data: keys
      });
    }
  }
});
info.messageHints = info.messageHints.slice(-10);
console.log(JSON.stringify(info, null, 2));
