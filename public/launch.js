const parameters = new URLSearchParams(location.search);
const chinese = parameters.get("locale")?.startsWith("zh");
document.documentElement.lang = chinese ? "zh-CN" : "en";
document.documentElement.classList.toggle("still", parameters.get("motion") === "off");
document.querySelector("[role=status]").textContent = chinese ? "正在启动…" : "Starting…";
document.getElementById("version").textContent = parameters.get("version");
