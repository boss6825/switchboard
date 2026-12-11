// Inlined in the standalone gallery. The answer gets the space left by the
// caption and stats. Measure the actual font, including descenders.
const only = new URLSearchParams(location.search).get("only");
const slots = [...document.querySelectorAll(".slot")];
if (only) {
  document.body.classList.add("only");
  slots.find((slot) => slot.dataset.n === only)?.classList.add("pick");
} else {
  const resize = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      target.querySelector(".card").style.transform = "scale(" + contentRect.width / 1080 + ")";
    }
  });
  for (const slot of slots) resize.observe(slot);
}

function fit(card) {
  const row = card.querySelector(".feature");
  const body = card.querySelector(".b");
  const panel = card.querySelector(".panel");
  const answer = card.querySelector(".a");

  // Dense quotes and user-supplied facts get priority over illustration size.
  for (let font = 36; body && row.clientHeight < 290 && font >= 27; font--) {
    body.style.fontSize = font + "px";
  }
  if (row.clientHeight < 260 && panel.offsetHeight) {
    const excess = 260 - row.clientHeight + card.scrollHeight - card.clientHeight;
    panel.style.zoom = Math.max(0.6, 1 - excess / panel.offsetHeight);
  }

  let low = 1;
  let high = +answer.dataset.max;
  while (low < high) {
    const size = Math.ceil((low + high) / 2);
    answer.style.fontSize = size + "px";
    if (answer.scrollWidth > answer.clientWidth + 1 || answer.offsetHeight > row.clientHeight)
      high = size - 1;
    else low = size;
  }
  answer.style.fontSize = low + "px";
}

document.fonts.ready.then(() => {
  for (const card of document.querySelectorAll(".card")) {
    if (card.offsetWidth) fit(card);
  }
  document.body.dataset.ready = "1";
});
