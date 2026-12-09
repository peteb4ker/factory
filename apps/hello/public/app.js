fetch("/api/hello")
  .then((r) => r.json())
  .then((d) => { document.getElementById("message").textContent = d.message; })
  .catch(() => { document.getElementById("message").textContent = "API unavailable"; });
