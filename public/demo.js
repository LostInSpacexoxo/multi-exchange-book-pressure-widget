if (location.pathname === "/") document.body.className = "demo";
window.BookPressure.mount("main", Object.fromEntries(new URLSearchParams(location.search)));
