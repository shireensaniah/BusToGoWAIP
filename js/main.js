// js/main.js
// Firestore version (compat SDK for simpler beginner usage)
// IMPORTANT: replace firebaseConfig with your project's config from Firebase console.

let db; // Firestore instance

function initFirebase() {
  if (db) return; // already initialized

  // ====== PASTE YOUR FIREBASE CONFIG BELOW ======
  // Get this object from Firebase console -> Project settings -> Your apps (Web)
  const firebaseConfig = {
    apiKey: "AIzaSyCnMDB32Pj3v4PAIta8lYRfazRNLjk61B4",
    authDomain: "bustogo-booking-system-waip.firebaseapp.com",
    projectId: "bustogo-booking-system-waip",
    storageBucket: "bustogo-booking-system-waip.firebasestorage.app",
    messagingSenderId: "312695950448",
    appId: "1:312695950448:web:4b9aaba5d78ca3900a38b5",
    measurementId: "G-QQ2JX8ZDRN"
  };


  // ==============================================

  firebase.initializeApp(firebaseConfig);
  db = firebase.firestore();
  console.log("Firebase initialized");
}

/* ---------------------------
  Routes collection helpers
   Collection: "routes"
   Document fields:
     - title (string)
     - description (string)
     - times (array)
     - seats (number)
---------------------------- */

async function saveRoute() {
  const title = document.getElementById("routeTitle").value.trim();
  const desc = document.getElementById("routeDesc").value.trim();
  const times = document.getElementById("routeTimes").value.split(",").map(t => t.trim()).filter(Boolean);
  const seats = Number(document.getElementById("routeSeats").value) || 40;

  if (!title || times.length === 0) {
    alert("Please enter a route title and at least one time slot.");
    return;
  }

  try {
    await db.collection("routes").add({
      title,
      description: desc,
      times,
      seats,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    alert("New route added!");
    document.getElementById("routeForm").reset();
    loadRoutes();
    loadBookingRoutes();
  } catch (err) {
    console.error(err);
    alert("Error saving route: " + err.message);
  }
}

async function loadRoutes() {
  const container = document.getElementById("routeList");
  if (!container) return;
  container.innerHTML = "<p style='text-align:center;color:#666;'>Loading routes...</p>";

  try {
    const snap = await db.collection("routes").orderBy("createdAt", "desc").get();
    if (snap.empty) {
      container.innerHTML = "<p style='text-align:center;color:#666;'>No routes available.</p>";
      return;
    }
    container.innerHTML = "";
    snap.forEach(doc => {
      const r = { id: doc.id, ...doc.data() };
      container.innerHTML += `
        <div style="border:1px solid #ccc;padding:10px;margin-bottom:10px;border-radius:8px;">
          <h3>${escapeHtml(r.title)}</h3>
          <p>${escapeHtml(r.description || "")}</p>
          <p><b>Times:</b> ${r.times.join(", ")}</p>
          <p><b>Seats:</b> ${r.seats}</p>
          <button onclick="deleteRoute('${r.id}')" style="background:#ef4444;color:white;border:none;padding:6px 10px;border-radius:5px;cursor:pointer;">Delete</button>
        </div>
      `;
    });
  } catch (err) {
    console.error(err);
    container.innerHTML = "<p style='color:red;text-align:center;'>Failed to load routes.</p>";
  }
}

async function deleteRoute(id) {
  if (!confirm("Are you sure you want to delete this route?")) return;
  try {
    await db.collection("routes").doc(id).delete();
    alert("Route deleted successfully!");
    loadRoutes();
    loadBookingRoutes();
    loadReport();
  } catch (err) {
    console.error(err);
    alert("Failed to delete route: " + err.message);
  }
}

/* ---------------------------
  Booking helpers
   Collection: "bookings"
   Document fields:
     - username
     - routeId
     - time
     - createdAt
---------------------------- */

async function loadBookingRoutes() {
  const select = document.getElementById("bookingRoute");
  if (!select) return;

  select.innerHTML = `<option value="">-- Select route --</option>`;

  try {
    const snap = await db.collection("routes").orderBy("title").get();
    snap.forEach(doc => {
      const r = { id: doc.id, ...doc.data() };
      const opt = document.createElement("option");
      opt.value = r.id;
      opt.text = r.title;
      select.add(opt);
    });
    loadTimes();
  } catch (err) {
    console.error(err);
    select.innerHTML = `<option value="">Error loading routes</option>`;
  }
}

async function loadTimes() {
  const routeSelect = document.getElementById("bookingRoute");
  const timeSelect = document.getElementById("bookingTime");
  if (!routeSelect || !timeSelect) return;

  const routeId = routeSelect.value;
  timeSelect.innerHTML = `<option value="">-- Select time --</option>`;
  if (!routeId) return;

  try {
    const doc = await db.collection("routes").doc(routeId).get();
    if (!doc.exists) return;
    const data = doc.data();
    (data.times || []).forEach(t => {
      const opt = document.createElement("option");
      opt.value = t;
      opt.text = t;
      timeSelect.add(opt);
    });
  } catch (err) {
    console.error(err);
    timeSelect.innerHTML = `<option value="">Error loading times</option>`;
  }
}

async function bookTicket() {
  const user = document.getElementById("username").value.trim();
  const routeId = document.getElementById("bookingRoute").value;
  const time = document.getElementById("bookingTime").value;

  if (!user || !routeId || !time) {
    return alert("Please complete all fields before booking.");
  }

  try {
    // Check seat availability for that route/time
    const routeDoc = await db.collection("routes").doc(routeId).get();
    if (!routeDoc.exists) {
      return alert("Selected route not found.");
    }
    const route = routeDoc.data();
    const q = await db.collection("bookings")
                    .where("routeId", "==", routeId)
                    .where("time", "==", time)
                    .get();
    const currentCount = q.size;
    if (currentCount >= (route.seats || 0)) {
      return alert("Sorry, this timeslot is fully booked.");
    }

    await db.collection("bookings").add({
      username: user,
      routeId,
      time,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    alert(`Ticket booked successfully for ${user} at ${time}!`);
    loadReport(); // refresh report
  } catch (err) {
    console.error(err);
    alert("Failed to book ticket: " + err.message);
  }
}

/* ---------------------------
  Report (chart + user lists)
---------------------------- */

async function loadReport() {
  const chartCanvas = document.getElementById("chart");
  const list = document.getElementById("userList");
  if (!chartCanvas || !list) return;

  try {
    // load routes
    const routesSnap = await db.collection("routes").orderBy("title").get();
    const routesArr = [];
    for (const doc of routesSnap.docs) {
      routesArr.push({ id: doc.id, ...doc.data() });
    }

    // counts per route
    const labels = routesArr.map(r => r.title);
    const counts = [];
    // compute booking list per route
    const bookingsSnap = await db.collection("bookings").get();
    const bookingsArr = bookingsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    routesArr.forEach(r => {
      const c = bookingsArr.filter(b => b.routeId === r.id).length;
      counts.push(c);
    });

    // render chart (Chart.js already loaded in report.html)
    if (window.Chart && chartCanvas) {
      // destroy older chart if exists
      if (chartCanvas._chartInstance) {
        chartCanvas._chartInstance.destroy();
      }
      const chart = new Chart(chartCanvas, {
        type: "bar",
        data: {
          labels: labels,
          datasets: [{
            label: "Tickets Booked",
            backgroundColor: labels.map(()=> "#3f5e3e"),
            data: counts
          }]
        },
        options: { responsive: true }
      });
      chartCanvas._chartInstance = chart;
    }

    // render user list per route
    list.innerHTML = "";
    for (const r of routesArr) {
      const bookedUsers = bookingsArr.filter(b => b.routeId === r.id);
      list.innerHTML += `
        <h3>${escapeHtml(r.title)}</h3>
        <ul>
          ${bookedUsers.map(u => `<li>${escapeHtml(u.username)} (${escapeHtml(u.time)})</li>`).join("") || '<li>No bookings yet</li>'}
        </ul>
      `;
    }
  } catch (err) {
    console.error(err);
    list.innerHTML = "<p style='color:red'>Failed to load report.</p>";
  }
}

/* ---------------------------
  Utility helpers
---------------------------- */

function escapeHtml(str) {
  if (!str && str !== 0) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

