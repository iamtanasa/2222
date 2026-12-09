// Funcție pentru afișarea countdown-ului către următoarea întâlnire din planificator

let nextMeetingCountdownTimer = null;

async function loadAndDisplayNextMeeting() {
  if (typeof _supabase === 'undefined') {
    hideNextMeetingCard();
    return;
  }

  try {
    // Încarcă evenimentele din planificator
    const { data, error } = await _supabase
      .from('PlannerEvents')
      .select('id, title, event_time')
      .order('event_time', { ascending: true });

    if (error || !Array.isArray(data) || data.length === 0) {
      hideNextMeetingCard();
      return;
    }

    // Găsim următoarea întâlnire din viitor
    const now = Date.now();
    const nextEvent = data.find((e) => new Date(e.event_time).getTime() > now);

    if (!nextEvent) {
      hideNextMeetingCard();
      return;
    }

    // Afișez card-ul și pornesc countdown-ul
    showNextMeetingCard(nextEvent);
    startNextMeetingCountdown(nextEvent);
  } catch (e) {
    console.warn('Nu pot încărca următoarea întâlnire:', e);
    hideNextMeetingCard();
  }
}

function showNextMeetingCard(event) {
  const card = document.getElementById('next-meeting-card');
  const textEl = document.getElementById('next-meeting-text');

  if (!card || !textEl) return;

  card.style.display = 'block';
  updateMeetingCountdownDisplay(event);
}

function hideNextMeetingCard() {
  const card = document.getElementById('next-meeting-card');
  if (card) card.style.display = 'none';
  if (nextMeetingCountdownTimer) {
    clearInterval(nextMeetingCountdownTimer);
    nextMeetingCountdownTimer = null;
  }
}

function updateMeetingCountdownDisplay(event) {
  const textEl = document.getElementById('next-meeting-text');
  if (!textEl) return;

  const eventTime = new Date(event.event_time).getTime();
  const now = Date.now();
  const diffMs = eventTime - now;

  if (diffMs <= 0) {
    textEl.innerHTML = `<strong>${event.title}</strong> - Acum! 🎉`;
    return;
  }

  // Calculez zile, ore, minute, secunde
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  // Format frumos
  let countdownText = '';
  if (days > 0) countdownText += `${days}d `;
  if (hours > 0) countdownText += `${hours}h `;
  if (minutes > 0) countdownText += `${minutes}m `;
  countdownText += `${seconds}s`;

  // Afis data și ora în format frumos
  const eventDate = new Date(event.event_time);
  const dateStr = eventDate.toLocaleDateString('ro-RO', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const timeStr = eventDate.toLocaleTimeString('ro-RO', {
    hour: '2-digit',
    minute: '2-digit',
  });

  textEl.innerHTML = `<strong>${event.title}</strong><br>
${dateStr} la ${timeStr}<br>
<span style="font-size: 1.1rem; font-weight: 600; color: #ffffff;">${countdownText}</span>`;
}

// Întâlnirile se cer de la Supabase o singură dată (și apoi doar din când în
// când); secundele se numără pe telefon. Înainte se făcea o cerere în fiecare
// secundă, ceea ce ținea internetul telefonului mereu pornit și îl încălzea.
let nextMeetingEvent = null;
let nextMeetingFetchedAt = 0;
const NEXT_MEETING_REFRESH_MS = 5 * 60 * 1000;

function startNextMeetingCountdown(event) {
  if (event) nextMeetingEvent = event;
  nextMeetingFetchedAt = Date.now();
  if (nextMeetingCountdownTimer) clearInterval(nextMeetingCountdownTimer);
  nextMeetingCountdownTimer = setInterval(() => {
    if (document.hidden || !nextMeetingEvent) return; // nimeni nu se uită: nu facem nimic
    if (Date.now() - nextMeetingFetchedAt > NEXT_MEETING_REFRESH_MS ||
        new Date(nextMeetingEvent.event_time).getTime() <= Date.now() - 60000) {
      nextMeetingFetchedAt = Date.now();
      loadAndDisplayNextMeeting();
      return;
    }
    updateMeetingCountdownDisplay(nextMeetingEvent);
  }, 1000);
}

// la revenirea în aplicație: ora e corectă imediat, iar lista se reîmprospătează dacă e veche
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !nextMeetingEvent) return;
  if (Date.now() - nextMeetingFetchedAt > NEXT_MEETING_REFRESH_MS) loadAndDisplayNextMeeting();
  else updateMeetingCountdownDisplay(nextMeetingEvent);
});
