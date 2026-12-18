const slapButton = document.getElementById("slapButton");
const slapNow = document.getElementById("slapNow");
const stage = document.getElementById("emojiStage");
const countEl = document.getElementById("count");
const caption = document.getElementById("stageCaption");
const impact = document.getElementById("impact");
const toast = document.getElementById("toast");
let slaps = 0;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}
function virtualSlap() {
  slaps += 1;
  countEl.textContent = slaps;
  impact.textContent = ["POW!", "SMACK!", "BONK!", "THWAP!"][Math.floor(Math.random() * 4)];
  stage.classList.remove("hit");
  void stage.offsetWidth;
  stage.classList.add("hit");
  caption.textContent = ["That was a VIRTUAL warning. 😤", "The imaginary ego has been bonked. 💢", "Still angry. Apology required. 💌", "Deep breaths... then explain yourself. 🙄"][Math.min(slaps - 1, 3)];
  showToast("Virtual slap delivered! No real people harmed. 💗");
}
slapButton.addEventListener("click", virtualSlap);
slapNow.addEventListener("click", virtualSlap);

function makeLetter() {
  const name = document.getElementById("apologyName").value.trim();
  const apology = document.getElementById("apologyText").value.trim();
  if (!apology) {
    showToast("Write your apology first, troublemaker. 😤");
    document.getElementById("apologyText").focus();
    return "";
  }
  return `Dear Anjali,\\n\\n${name ? `It's ${name}. ` : ""}I'm sorry. ${apology}\\n\\nI understand that my actions and words matter, and I want to show you through my actions that I mean this apology.\\n\\nWith love,\\n${name || "Your boyfriend"} 💗`;
}
document.getElementById("previewBtn").addEventListener("click", () => {
  const letter = makeLetter();
  if (!letter) return;
  const preview = document.getElementById("preview");
  preview.textContent = letter;
  preview.hidden = false;
  preview.scrollIntoView({ behavior: "smooth", block: "nearest" });
});
document.getElementById("copyBtn").addEventListener("click", async () => {
  const letter = makeLetter();
  if (!letter) return;
  try {
    await navigator.clipboard.writeText(letter);
    showToast("Apology letter copied! 📋");
  } catch {
    const area = document.createElement("textarea");
    area.value = letter;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    showToast("Apology letter copied! 📋");
  }
});
function updateContactLinks() {
  const text = makeLetter();
  if (!text) return false;
  document.getElementById("whatsappLink").href = "https://wa.me/918620050503?text=" + encodeURIComponent(text);
  document.getElementById("emailLink").href = "mailto:anjalipatalbansi637@gmail.com?subject=" + encodeURIComponent("My Apology 💌") + "&body=" + encodeURIComponent(text);
  return true;
}
document.getElementById("whatsappLink").addEventListener("click", event => {
  if (!updateContactLinks()) event.preventDefault();
});
document.getElementById("emailLink").addEventListener("click", event => {
  if (!updateContactLinks()) event.preventDefault();
});
