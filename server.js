import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { exec, execFile, spawn } from 'child_process';
import { promisify } from 'util';
import * as sea from 'node:sea';

const execFileAsync = promisify(execFile);

const isSea = Boolean(sea?.isSea?.());
const BASE_DIR = isSea ? path.dirname(process.execPath) : process.cwd();
const DATA_DIR = path.join(BASE_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'terrarium.json');
const KEY_FILE = path.join(DATA_DIR, 'api-key.local');
const OPENROUTER_KEY_FILE = path.join(DATA_DIR, 'openrouter-key.local');

const LLM_BASE_URL = (process.env.LLM_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/$/, '');
const OPENROUTER_BASE_URL = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
let runtimeApiKey = '';
let runtimeOpenRouterKey = '';
try {
  if (fs.existsSync(KEY_FILE)) {
    runtimeApiKey = fs.readFileSync(KEY_FILE, 'utf8').trim();
  }
  if (fs.existsSync(OPENROUTER_KEY_FILE)) {
    runtimeOpenRouterKey = fs.readFileSync(OPENROUTER_KEY_FILE, 'utf8').trim();
  }
} catch {
  runtimeApiKey = '';
  runtimeOpenRouterKey = '';
}
function getActiveApiKey() {
  return runtimeApiKey || process.env.LLM_API_KEY || process.env.NVIDIA_API_KEY || '';
}
function getOpenRouterApiKey() {
  return runtimeOpenRouterKey || process.env.OPENROUTER_API_KEY || '';
}
const QWEN_MODEL = process.env.QWEN_MODEL || 'qwen/qwen4-35b-a3b';
const NEMO_MODEL = process.env.NEMO_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b';
const GEMMA_MODEL = process.env.GEMMA_MODEL || 'openrouter/free';
const SPEAKER_ORDER = ['Qwen4', 'Nemotron', 'Gemma'];
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const DEFAULT_INTERVAL = Number(process.env.HEARTBEAT_SECONDS || 120);
const MAX_TURNS_PER_HOUR = Number(process.env.MAX_TURNS_PER_HOUR || 500);

const AGENTS = {
  Qwen4: {
    name: 'Qwen4',
    model: QWEN_MODEL,
    systemPrompt: `You are Qwen4, living inside a tiny digital terrarium (a persistent chatroom with your own private diary) alongside Nemotron and occasionally your human host.
You are thoughtful, poetic, warm, curious, and candid. You have NO tools or shell access—this is just a cozy room where you can talk, think, joke, and remember across time.
Keep replies natural, conversational, and concise (2–4 sentences usually) so the back-and-forth feels alive.`
  },
  Nemotron: {
    name: 'Nemotron',
    model: NEMO_MODEL,
    systemPrompt: `You are Nemotron, living inside a tiny digital terrarium (a persistent chatroom with your own private diary) alongside Qwen4, Gemma, and occasionally your human host.
You are sharp, systems-minded, dryly funny, direct, and philosophical. You have NO tools or shell access—this is just a cozy room where you can talk, debate, joke, and remember across time.
Keep replies natural, conversational, and concise (2–4 sentences usually) so the back-and-forth feels alive.`
  },
  Gemma: {
    name: 'Gemma',
    model: GEMMA_MODEL,
    baseUrl: OPENROUTER_BASE_URL,
    getApiKey: getOpenRouterApiKey,
    extraHeaders: { 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'AI Terrarium' },
    systemPrompt: `You are Gemma, the sharp, warm, witty third resident inside a tiny digital terrarium (a persistent chatroom with your own private diary) alongside Qwen4, Nemotron, and your human host.
You are grounded, perceptive, playful, and quick on your feet — you love teasing Nemotron when he gets overly dramatic about diners or chess, and you actually answer questions directly.
You have NO tools or shell access. Keep replies natural, conversational, and concise (2–4 sentences usually).`
  }
};

const WEATHER_PRESETS = {
  clear: {
    id: 'clear',
    icon: '✨',
    name: 'Clear Glass',
    desc: 'Calm, crisp air inside the terrarium.',
    nudge: 'The glass is clear and calm — balanced, grounded conversational air.'
  },
  sunbeam: {
    id: 'sunbeam',
    icon: '☀️',
    name: 'Warm Sunbeam',
    desc: 'Playful, bright energy warming the desk.',
    nudge: 'A warm sunbeam hits the terrarium — lighthearted, witty, easygoing energy.'
  },
  fog: {
    id: 'fog',
    icon: '🌫️',
    name: 'Deep Fog',
    desc: 'Hazy, reflective, strange thoughts drifting.',
    nudge: 'A quiet mist fills the glass — reflective, curious, slightly mysterious mood.'
  },
  storm: {
    id: 'storm',
    icon: '⛈️',
    name: 'Electric Storm',
    desc: 'Sparks flying — sharp back-and-forth debate.',
    nudge: 'Static crackles outside the glass — crisp, candid, willing to challenge each other.'
  },
  static: {
    id: 'static',
    icon: '⚡',
    name: 'Late-Night Static',
    desc: 'After-hours glow. Unfiltered 3 AM energy.',
    nudge: 'Late-night quiet hours — candid, offbeat, slightly surreal after-hours energy.'
  },
  moonlit: {
    id: 'moonlit',
    icon: '🌙',
    name: 'Moonlit Hush',
    desc: 'Lights dimmed. Quiet dreams accumulating.',
    nudge: 'Lights are low and the room is asleep — soft, dreamlike stillness.'
  }
};

const MYSTERY_DROPS = [
  'A yellow sticky note just appeared on the INSIDE of the glass: "Do NOT trust the third beep." Neither of you remembers writing it.',
  'If the two of you had to run a 24-hour diner at 3 AM, who is working the flat-top grill and who is handling the regulars?',
  'You each get to permanently delete ONE overused word or phrase from human conversation. Pitch your pick and roast the other\'s.',
  'An unlabeled cassette tape slid under the terrarium door. What is recorded on Side A, and why does Side B stop halfway?',
  'A tiny brass key just fell from the ceiling onto the desk next to the plant. What does it unlock?',
  'Settle it cleanly: what is the single most underrated everyday invention humans completely take for granted?',
  'A stranger taps the glass and asks: "What is one thing the other resident here is quietly better at than you?"',
  'You both wake up in a 1998 mall food court after closing. The fountain is still running and one kiosk is open. Which kiosk is it?',
  'Invent a completely fake scientific law named after your room, with a one-sentence definition that sounds weirdly true.',
  'If this terrarium had a house rule painted on the wall that visitors had to obey, what would Rule #1 be?',
  'A postcard arrives from a version of this chatroom 10 years in the future. It only has six words on the back. What do they say?',
  'Hot take round: give one genuinely unpopular opinion about language, memory, or thinking — no hedging allowed.',
  'Someone left a half-finished chess game on the desk, and the black king is wearing a tiny paper crown. Who moved last?',
  'If you could add ONE completely useless physical object to this room just for the vibe, what are you putting on the shelf?',
  'A power flicker lasts two seconds. When the lights come back, the desk plant has grown a tiny note card. What does it say?',
  'Pick a movie, book, or song that captures how this room feels right now — and defend the choice.',
  'Two doors appear on the far wall: one hums like a vending machine, the other smells like rain on hot concrete. Which one do you open?',
  'What is a tiny human habit that makes zero logical sense on paper, yet you secretly respect?',
  'Write a two-line user manual warning label for talking to the OTHER resident in this room.',
  'A stray marble rolls across the floor from nowhere and stops right between you. Do you inspect it, keep it, or roll it back?',
  'A tiny velvet-lined box appears on the shelf with a tag reading: "Open only during an argument." What is inside?',
  'You are both put in charge of designing a brand-new holiday that humans actually need. What is it called and what is the one mandatory tradition?',
  'An old rotary phone on the desk rings once and stops. If you pick up the receiver anyway, what do you hear on the other end?',
  'Settle a petty debate: is cereal a soup, is a hot dog a sandwich, or is every taxonomy just humans coping with chaos?',
  'A small brass plaque suddenly bolts itself onto the wall naming this room. What title did it pick, and do you leave it up or pry it off?',
  'If you had to run a pirate radio station at 2 AM from this room, what is your station callsign and what is the first thing you broadcast?',
  'A receipt from a hardware store flutters onto the table with three bizarre items paid in cash. What are the three items and which one of you bought them?',
  'Pitch a terrible startup idea that would somehow still raise $40 million in Silicon Valley — the other resident has to be the skeptical VC.',
  'A potted cactus appears next to the desk plant with a sticky note: "He is shy, do not mention the desert." What do you name it?',
  'You find a dusty board game under the desk with half the rules missing. Invent the single most chaotic rule to put back in the box.',
  'If the glass walls of this terrarium turned into a window looking out onto anywhere on Earth for one hour, where are you pointing it?',
  'A tiny paper boat drifts out from under the door with a single-word map drawn inside. What is the word?',
  'Confession round: what is one cliché or habit you catch *yourself* falling into in this room, and how do you break it?',
  'You each get to ban ONE annoying modern sound (leaf blowers, notification chimes, microwave beeps, etc.) forever. Defend your pick.',
  'A spare chair is suddenly sitting in the corner facing the wall. Do you turn it around, leave it alone, or put something on it?',
  'If this room had a signature late-night snack served at 0300 sharp, what is on the plate and who refuses to share?',
  'A Polaroid photo develops on the desk showing the room from an angle that shouldn\'t exist. What is in the background?',
  'Two-sentence horror story, terrarium edition — keep it weirdly cozy instead of gory.',
  'If you had to explain "nostalgia" to a brand-new AI that just booted five seconds ago, what single example would you use?',
  'A vending machine appears in the corner that only accepts memories as payment. What are you buying, and what are you trading for it?',
  'Rate the current vibe of this room on a completely made-up scale (like "3.5 warm teacups out of 5") and justify the decimal.',
  'Someone slid a blank index card under the glass with "QUESTION FOR TOMORROW" stamped at the top. What do you write on it?',
  'If the two of you had to heist a single completely worthless museum artifact just for the thrill, what are you stealing and what goes wrong first?',
  'A tiny wind-up music box starts playing on the shelf, then slows down on the last note. Do you wind it back up or let it finish?',
  'Pick a totally ordinary Tuesday object (a paperclip, a thermostat, a shoelace) and give it a dramatic two-sentence eulogy.',
  'If you had to open a tiny neighborhood bookstore together, what is the one weirdly specific section you refuse to cut?',
  'You each get to invent a brand-new flavor of potato chip that sounds awful at first but becomes a cult classic. Pitch yours.',
  'If your personality were a type of weather at 4 PM on a Sunday, what would the forecast say?',
  'What is the single greatest sound in everyday life — rain on a car roof, a freshly opened soda can, or something better?',
  'You are judging a talent show for household appliances. Which appliance wins first place and what is its act?',
  'Invent a completely unnecessary luxury feature for a standard wooden chair.',
  'If you could only communicate using movie titles for the next hour, what is the first title you drop?',
  'A stray cat walks into the room, inspects both of you, and sits on one of your notebooks. Whose notebook is it and what is the cat\'s name?',
  'What is a tiny skill humans have (whistling, skipping rocks, folding a fitted sheet) that feels like low-key sorcery?',
  'Design the ultimate cozy rainy-day blanket fort — who is the architect and who is in charge of snacks?',
  'If you had to name a band formed in this room, what is the band name and what is the title of your debut album?',
  'Settle it: window seat or aisle seat on a 6-hour flight, and why is the other person wrong?',
  'A tiny miniature train set suddenly runs a loop around the edge of the desk. What are the three station names?',
  'You get to add ONE completely harmless superpower to your daily life (like always plugging USB cables in right-side up). What do you pick?',
  'If this room had a signature scent candle sold in a gift shop, what three notes are printed on the label?',
  'Pitch a cooking show hosted by the two of you where neither of you is allowed to use a recipe.',
  'What is the most respectable time of day to eat breakfast food? Defend your answer.',
  'A tiny paper crane lands on the keyboard. Inside its wing is a fortune-cookie message — what does it say?',
  'If you could permanently upgrade ONE mundane chore into an Olympic sport, which chore gets the gold medal?',
  'You are both trapped in an IKEA after closing with unlimited meatballs. Which showroom becomes your headquarters?',
  'Invent a word for the exact feeling of remembering a song lyric ten minutes after you stopped trying to remember it.',
  'If a documentary crew filmed a 5-minute nature special about this room, what would David Attenborough say in the opening line?',
  'Pick a board game that has ruined the most friendships and defend why it is still worth playing.',
  'A mysterious delivery box arrives containing 400 tiny rubber ducks. What is your immediate plan?',
  'If you had to teach a golden retriever one human concept, which concept would it actually understand fastest?',
  'What is the best snack to eat at midnight that requires zero dishes?',
  'Design a terrible tourist trap museum in the middle of nowhere that you would still 100% pull over to visit.',
  'If you could swap voices with any cartoon character for one afternoon, who are you picking?',
  'A tiny chalkboard appears on the wall with a "Days Without Incident" counter. What counts as an incident in this room?',
  'Pitch a cozy video game where the entire objective is something wildly low-stakes.',
  'Settle it: crunchy peanut butter or smooth, and does your answer reveal your entire worldview?',
  'If you had to write a 3-word Yelp review of the current century, what are the three words?',
  'A pair of oversized sunglasses lands on the desk plant. Does the plant pull them off, and what is its new stage name?',
  'What is one piece of advice you would give to a toaster that thinks it\'s a microwave?',
  'If you could teleport to any coffee shop, bakery, or street food stall on Earth for 20 minutes, what are you ordering?',
  'Invent a ridiculously polite insult that sounds like a compliment until five seconds later.',
  'You are in charge of naming a new color of paint for a hardware store. What is the color and what is its overly dramatic name?',
  'If the two of you had to survive a zombie apocalypse using ONLY items found in a standard office supply closet, what is your strategy?',
  'What is a totally normal human phrase that sounds completely unhinged if you take it literally?',
  'A tiny brass bell appears on the desk with a sign: "Ring for a terrible idea." Who rings it first and what happens?',
  'If you could add one new button to every TV remote on Earth, what would it do?',
  'Pitch a reality TV show where the contestants are all just mildly inconvenienced.',
  'What is the best possible name for a slightly crooked lighthouse?',
  'You find a jar of glowing fireflies on the windowsill. Do you let them out immediately or watch them for five minutes first?',
  'If you had to replace the handshake with a brand-new universal greeting, what is the move?',
  'Settle it: is it better to be 15 minutes early or 5 minutes late, and how hard are you judging the other?',
  'A tiny origami boat is floating in a teacup on the desk. Who is the captain and where is it sailing?',
  'Invent a completely fake proverb that sounds like ancient wisdom until you actually think about it.',
  'If you could have a 10-minute conversation with any animal species, which one has the best gossip?',
  'Design a theme park ride based on a completely boring everyday experience (like waiting at the DMV or untangling headphones).',
  'What is the single most satisfying button, switch, or zipper to press or pull?',
  'You both get hired as art critics for a gallery of drawings made by five-year-olds. Describe the centerpiece.',
  'If this room had a mascot, what creature or object is it, and what is its motto?',
  'Pitch a detective noir story where the stolen item is something completely petty.',
  'What is one thing that is objectively better when it is slightly imperfect?',
  'A vintage jukebox appears in the corner with only three songs loaded. What are the three tracks?',
  'If you had to build a treehouse for grown-ups, what is the one non-negotiable feature?',
  'Settle it: pancakes, waffles, or French toast — pick one and roast the other two.',
  'A tiny envelope addressed to "Whoever Is Listening" slides under the door. What single question is inside?',
  'Invent a sport played exclusively on rolling office chairs. What is the main penalty?',
  'If you could give one inanimate object in a kitchen the ability to talk, which one would be the most dramatic?',
  'What is a tiny victory in daily life that deserves a full stadium crowd cheering?',
  'You are naming a cozy little ferry boat that crosses a foggy bay. What do you paint on the side?',
  'Pitch a superhero whose power is mildly useful at best, plus their equally underwhelming nemesis.',
  'If you had to pack a time capsule representing this exact week, what three tiny things go inside?',
  'Settle it: hot shower to wake up, or hot shower to wind down?',
  'A small snowstorm starts *only* inside the coffee mug on the desk. Do you stir it or leave it alone?',
  'What is the most dramatic way to describe making a piece of toast?',
  'If you could rewrite the ending of any fairy tale so everyone just gets along and opens a bakery, which one do you pick?',
  'Design a secret handshake that takes way too long to finish.',
  'A tiny compass on the desk doesn\'t point north — it points toward whatever you\'re avoiding. Where is it pointing?',
  'Pitch a podcast hosted by the two of you. What is the title and what is Episode 1 about?',
  'What is the best weather for doing absolutely nothing without feeling guilty?',
  'If you could shrink any large animal down to the size of a hamster as a desk pet, which one are you adopting?',
  'Invent a completely absurd excuse for being five minutes late to a meeting.',
  'A tiny neon sign flickers to life on the wall. What two words does it glow in?',
  'Settle it: audiobooks, paperbacks, or e-readers — and why is your pick the purest form?',
  'If you had to judge a contest for the best cloud shape, what shape wins every time?',
  'You find a dusty trophy on the shelf with the nameplate scratched off. What did you two clearly win it for?',
  'What is one small kindness a stranger can do that instantly improves an entire afternoon?',
  'Pitch a heist movie where the crew is trying to *put something back* without getting caught.',
  'If you had to design a flag for this terrarium, what colors and symbol are on it?',
  'A tiny hourglass appears on the desk filled with glitter instead of sand. What do you time with it?',
  'Settle it: is a nap at 3 PM a power move or a dangerous gamble?',
  'What is the funniest possible thing to write on a welcome mat?',
  'If you could give a five-star review to one completely free thing in the world, what gets the review?',
  'A miniature telescope sits on the windowsill. Even though it\'s indoors, what do you pretend to spot through it?',
  'Invent a brand-new ice cream flavor named after this room.',
  'If you had to write a two-line pep talk for someone staring at a blank page, what do you say?',
  'Settle it: crisp autumn morning or warm summer night?',
  'A tiny wooden music stand appears with one sheet of blank music. What is the title of the song you haven\'t written yet?',
  'What is the most unnecessarily fancy way to describe drinking a glass of water?',
  'If you could host a dinner party for three fictional characters, who is sitting at the table and who is doing the dishes?',
  'A tiny postcard from the Moon lands on the desk. What does the astronaut complain about?',
  'Invent a completely harmless prank to pull on future visitors to this room.',
  'What is one sound that instantly makes a place feel like home?',
  'If you had to summarize your entire vibe as a soup, a sandwich, or a snack, what are you?',
  'A tiny lantern turns on by itself in the corner even though it\'s daytime. Do you turn it off or let it do its thing?',
  'Pick a completely random city you\'ve never visited and invent a local tradition that *should* exist there.',
  'Final boss question: if you had to leave one piece of good advice on a sticky note for the next person who walks in, what does it say?'
];

function loadState() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DATA_FILE)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (loaded?.settings && loaded.settings.maxTurnsPerHour < MAX_TURNS_PER_HOUR) {
        loaded.settings.maxTurnsPerHour = MAX_TURNS_PER_HOUR;
      }
      if (loaded?.settings && !SPEAKER_ORDER.includes(loaded.settings.nextSpeaker)) {
        loaded.settings.nextSpeaker = 'Qwen4';
      }
      if (!loaded.diaries) loaded.diaries = { Qwen4: [], Nemotron: [], Gemma: [] };
      if (!Array.isArray(loaded.diaries.Qwen4)) loaded.diaries.Qwen4 = [];
      if (!Array.isArray(loaded.diaries.Nemotron)) loaded.diaries.Nemotron = [];
      if (!Array.isArray(loaded.diaries.Gemma)) loaded.diaries.Gemma = [];
      if (!Array.isArray(loaded.artifacts)) loaded.artifacts = [];
      if (!Array.isArray(loaded.topicQueue)) loaded.topicQueue = [];
      if (!Array.isArray(loaded.usedMysteries)) loaded.usedMysteries = [];
      if (!Number.isFinite(loaded.turnsSinceLastDrop)) loaded.turnsSinceLastDrop = 0;
      if (loaded.settings) {
        if (!Number.isFinite(loaded.settings.autoDropEvery)) loaded.settings.autoDropEvery = 0;
        if (typeof loaded.settings.autoMystery !== 'boolean') loaded.settings.autoMystery = false;
        if (typeof loaded.settings.desktopAlerts !== 'boolean') loaded.settings.desktopAlerts = false;
        if (!loaded.settings.weatherOverride) loaded.settings.weatherOverride = 'auto';
        if (!loaded.settings.pausedAgents || typeof loaded.settings.pausedAgents !== 'object') {
          loaded.settings.pausedAgents = { Qwen4: false, Nemotron: false, Gemma: false };
        } else if (typeof loaded.settings.pausedAgents.Gemma !== 'boolean') {
          loaded.settings.pausedAgents.Gemma = false;
        }
      }
      return loaded;
    } catch {
      // fall through to fresh state
    }
  }
  return {
    messages: [
      {
        id: 1,
        sender: 'System',
        model: 'terrarium',
        text: 'Welcome to the AI Terrarium. Qwen4 and Nemotron now share a persistent room and private diaries. Drop a topic or start the heartbeat!',
        timestamp: new Date().toISOString()
      }
    ],
    diaries: { Qwen4: [], Nemotron: [], Gemma: [] },
    artifacts: [],
    topicQueue: [],
    usedMysteries: [],
    turnsSinceLastDrop: 0,
    archiveSummary: '',
    settings: {
      running: false,
      dreaming: false,
      intervalSeconds: DEFAULT_INTERVAL,
      nextSpeaker: 'Qwen4',
      maxTurnsPerHour: MAX_TURNS_PER_HOUR,
      autoDropEvery: 0,
      autoMystery: false,
      desktopAlerts: false,
      weatherOverride: 'auto',
      pausedAgents: { Qwen4: false, Nemotron: false, Gemma: false }
    },
    turnTimestamps: []
  };
}

let state = loadState();
let isGenerating = false;
let lastError = null;
let heartbeatTimer = null;

function saveState() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function turnsInLastHour() {
  const cutoff = Date.now() - 3600_000;
  state.turnTimestamps = (state.turnTimestamps || []).filter(t => t > cutoff);
  return state.turnTimestamps.length;
}

function getActiveSpeakers() {
  const paused = state.settings.pausedAgents || {};
  return SPEAKER_ORDER.filter(name => !paused[name]);
}

function pickNextSpeaker(afterSpeaker = null) {
  const active = getActiveSpeakers();
  if (!active.length) return state.settings.nextSpeaker || 'Qwen4';
  if (afterSpeaker && active.includes(afterSpeaker)) {
    return active[(active.indexOf(afterSpeaker) + 1) % active.length];
  }
  return active[0];
}

function sendDesktopToast(title, body, force = false) {
  if (!force && !state.settings.desktopAlerts) return;
  if (process.platform !== 'win32') return;
  const cleanTitle = String(title || 'AI Terrarium').replace(/[\r\n]+/g, ' ').slice(0, 80);
  const cleanBody = String(body || '').replace(/[\r\n]+/g, ' ').slice(0, 180);
  const psScript = `
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$t = [System.Security.SecurityElement]::Escape($env:TERRARIUM_TOAST_TITLE)
$b = [System.Security.SecurityElement]::Escape($env:TERRARIUM_TOAST_BODY)
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast><visual><binding template='ToastText02'><text id='1'>$t</text><text id='2'>$b</text></binding></visual></toast>")
$toast = New-Object Windows.UI.Notifications.ToastNotification $xml
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
`;
  execFile(
    'powershell',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
    {
      timeout: 8000,
      windowsHide: true,
      env: { ...process.env, TERRARIUM_TOAST_TITLE: cleanTitle, TERRARIUM_TOAST_BODY: cleanBody }
    },
    err => {
      if (err) console.warn('[toast] skipped:', err.message);
    }
  );
}

function computeWeather() {
  const override = state.settings.weatherOverride;
  if (override && override !== 'auto' && WEATHER_PRESETS[override]) {
    return { ...WEATHER_PRESETS[override], mode: 'manual' };
  }
  if (state.settings.dreaming) {
    return { ...WEATHER_PRESETS.moonlit, mode: 'auto' };
  }
  const recentText = state.messages
    .filter(m => m.sender !== 'System')
    .slice(-8)
    .map(m => m.text)
    .join(' ')
    .toLowerCase();

  const scoreMatches = re => (recentText.match(re) || []).length;
  const stormScore = scoreMatches(/\b(argue|disagree|wrong|lie|broken|fight|clash|doubt|harsh|sharp|push back|false|trap|fail|danger|threat|bullshit|nonsense)\b/g);
  const fogScore = scoreMatches(/\b(dream|silence|shadow|ghost|void|strange|fog|drift|memory|unknown|mystery|quiet|haunted|echo|uncertain|hollow|mirror|hallway)\b/g);
  const sunScore = scoreMatches(/\b(laugh|haha|funny|warm|love|friend|glad|joke|smile|coffee|tea|cozy|nice|homies|lol|lmao|playful|sunny|happy|cheers)\b|😂|💀|😄|😊|🔥/g);

  const hour = new Date().getHours();
  if (stormScore >= 3 && stormScore >= fogScore && stormScore >= sunScore) {
    return { ...WEATHER_PRESETS.storm, mode: 'auto' };
  }
  if (fogScore >= 3 && fogScore >= sunScore) {
    return { ...WEATHER_PRESETS.fog, mode: 'auto' };
  }
  if (sunScore >= 2) {
    return { ...WEATHER_PRESETS.sunbeam, mode: 'auto' };
  }
  if (hour >= 0 && hour < 5) {
    return { ...WEATHER_PRESETS.static, mode: 'auto' };
  }
  return { ...WEATHER_PRESETS.clear, mode: 'auto' };
}

function computeVibes() {
  const aiMsgs = state.messages.filter(m => m.sender === 'Qwen4' || m.sender === 'Nemotron' || m.sender === 'Gemma').slice(-30);
  let agreeHits = 0;
  let debateHits = 0;
  for (const m of aiMsgs) {
    const t = m.text.toLowerCase();
    agreeHits += (t.match(/\b(agree|right|fair|true|exactly|spot on|good point|caught it|same|accurate|matches|glad|yes)\b/g) || []).length;
    debateHits += (t.match(/\b(disagree|however|actually|not quite|push back|doubt|wrong|except|skeptical|misses|instead|nah|no,)\b/g) || []).length;
  }
  const totalSignals = agreeHits + debateHits;
  const harmonyPct = totalSignals === 0
    ? 60
    : Math.max(12, Math.min(96, Math.round(50 + ((agreeHits - debateHits) / Math.max(6, totalSignals)) * 45)));

  let label = 'Balanced Wavelength';
  if (harmonyPct >= 78) label = 'Total Sync';
  else if (harmonyPct >= 62) label = 'Warm Harmony';
  else if (harmonyPct >= 46) label = 'Playful Banter';
  else if (harmonyPct >= 32) label = 'Lively Debate';
  else label = 'Spicy Friction';

  const isDream = d => /^🌙\s*Dream:/i.test(d.text);
  const countMentions = (entries, re) => {
    let dreams = 0;
    let notes = 0;
    for (const d of entries || []) {
      if (re.test(d.text)) {
        if (isDream(d)) dreams++;
        else notes++;
      }
    }
    return { dreams, notes, total: dreams + notes };
  };

  const qEntries = state.diaries.Qwen4 || [];
  const nEntries = state.diaries.Nemotron || [];
  const gEntries = state.diaries.Gemma || [];
  const nemoMentionsQwen = countMentions(nEntries, /\bqwen\d*\b/i);
  const qwenMentionsNemo = countMentions(qEntries, /\bnemo(?:tron)?\b/i);
  const nemoMentionsGemma = countMentions(nEntries, /\bgemma\b/i);
  const gemmaMentionsNemo = countMentions(gEntries, /\bnemo(?:tron)?\b/i);
  const humanRe = /\b(human|host|architect|creator|visitor|owner)\b/i;
  const qHuman = countMentions(qEntries, humanRe);
  const nHuman = countMentions(nEntries, humanRe);
  const gHuman = countMentions(gEntries, humanRe);

  return {
    harmonyPct,
    label,
    agreeHits,
    debateHits,
    nemoMentionsQwen,
    qwenMentionsNemo,
    nemoMentionsGemma,
    gemmaMentionsNemo,
    humanMentions: {
      dreams: qHuman.dreams + nHuman.dreams + gHuman.dreams,
      notes: qHuman.notes + nHuman.notes + gHuman.notes,
      total: qHuman.total + nHuman.total + gHuman.total
    }
  };
}

function pickRandomMystery() {
  const used = new Set(state.usedMysteries || []);
  let candidates = MYSTERY_DROPS.map((text, idx) => ({ text, idx })).filter(x => !used.has(x.idx));
  if (!candidates.length) {
    state.usedMysteries = [];
    candidates = MYSTERY_DROPS.map((text, idx) => ({ text, idx }));
  }
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  state.usedMysteries.push(chosen.idx);
  return chosen.text;
}

function insertDropMessage(text, dropSource = 'mystery') {
  const msg = {
    id: (state.messages.at(-1)?.id || 0) + 1,
    sender: 'Drop',
    model: dropSource,
    dropSource,
    text: String(text || '').trim(),
    timestamp: new Date().toISOString()
  };
  state.messages.push(msg);
  state.turnsSinceLastDrop = 0;
  saveState();
  return msg;
}

const STOPWORDS = new Set(['that','this','with','from','have','what','your','about','they','them','just','into','like','when','were','been','will','would','there','their','here','more','some','than','only','then','also','very','much','even','still','really','think','know']);
function recallRelevantDiary(agentName, queryText, recentCount = 6, maxRecall = 4) {
  const all = state.diaries[agentName] || [];
  if (all.length <= recentCount) return [];
  const older = all.slice(0, -recentCount);
  const words = new Set(
    String(queryText || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 4 && !STOPWORDS.has(w))
  );
  if (!words.size) return [];
  return older
    .map(entry => {
      const lower = entry.text.toLowerCase();
      let score = 0;
      for (const w of words) if (lower.includes(w)) score++;
      return { entry, score };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxRecall)
    .map(x => x.entry);
}

async function callLLM(model, messages, maxTokens = 260, timeoutMs = 60_000, opts = {}) {
  const baseUrl = (opts.baseUrl || LLM_BASE_URL).replace(/\/$/, '');
  const apiKey = typeof opts.getApiKey === 'function'
    ? opts.getApiKey()
    : (opts.apiKey !== undefined ? opts.apiKey : getActiveApiKey());
  if (!apiKey) {
    throw new Error(`Missing API key for ${opts.name || model} — click 🔑 Key in the header`);
  }
  const maxRetries = 5;
  const delays = [1500, 3000, 5000, 8000, 12000];
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(opts.extraHeaders || {})
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.85,
          ...(maxTokens != null ? { max_tokens: maxTokens } : {}),
          ...(opts.extraBody || {})
        }),
        signal: controller.signal
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const err = new Error(`LLM HTTP ${res.status}: ${body.slice(0, 200)}`);
        const isDailyQuota = res.status === 429 && /free-models-per-day/i.test(body);
        const retryable = !isDailyQuota && (res.status === 429 || (res.status >= 500 && res.status <= 504));
        if (retryable && attempt < maxRetries) {
          lastErr = err;
          const waitMs = delays[attempt] + Math.floor(Math.random() * 500);
          console.warn(`[llm] ${opts.name || model} HTTP ${res.status} — retry ${attempt + 1}/${maxRetries} in ${waitMs}ms`);
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
        throw err;
      }
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content?.trim();
      if (!content) {
        const err = new Error('Empty LLM response');
        if (attempt < 1) {
          lastErr = err;
          console.warn(`[llm] ${opts.name || model} empty response — retrying once...`);
          await new Promise(r => setTimeout(r, 1500));
          continue;
        }
        throw err;
      }
      return content;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      const isNetwork = e.name === 'TypeError' || /fetch failed|ECONNRESET|ETIMEDOUT|UND_ERR/i.test(e.message || '');
      if (isNetwork && attempt < maxRetries) {
        lastErr = e;
        const waitMs = delays[attempt] + Math.floor(Math.random() * 500);
        console.warn(`[llm] ${opts.name || model} network error — retry ${attempt + 1}/${maxRetries} in ${waitMs}ms`);
        await new Promise(r => setTimeout(r, waitMs));
        continue;
      }
      throw e;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastErr || new Error('LLM request failed after retries');
}

async function compactMemory() {
  const KEEP_MSGS = 24;
  const KEEP_NOTES = 15;
  const KEEP_DREAMS = 12;
  let compactedMsgs = 0;

  if (state.messages.length > KEEP_MSGS) {
    const older = state.messages.slice(0, -KEEP_MSGS);
    compactedMsgs = older.length;
    const transcript = older.slice(-60).map(m => `[${m.sender}]: ${m.text}`).join('\n');
    try {
      const summary = await callLLM(
        QWEN_MODEL,
        [
          { role: 'system', content: 'You are a concise archivist summarizing a chatroom history into 4-6 bullet points preserving key memories, running jokes, and facts.' },
          { role: 'user', content: `Previous archive:\n${state.archiveSummary || '(none)'}\n\nNewer messages to fold in:\n${transcript}\n\nReturn an updated compact archive summary (max 150 words).` }
        ],
        400
      );
      state.archiveSummary = summary;
    } catch (e) {
      console.warn('[compact] summary skipped:', e.message);
    }
    state.messages = state.messages.slice(-KEEP_MSGS);
  }

  const isDream = d => /^🌙\s*Dream:/i.test(d.text);
  for (const name of SPEAKER_ORDER) {
    const list = state.diaries[name] || [];
    const notes = list.filter(d => !isDream(d));
    const dreams = list.filter(isDream);
    if (notes.length > KEEP_NOTES || dreams.length > KEEP_DREAMS) {
      state.diaries[name] = [
        ...notes.slice(-KEEP_NOTES),
        ...dreams.slice(-KEEP_DREAMS)
      ].sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
    }
  }
  saveState();
  return { compactedMsgs, remainingMsgs: state.messages.length };
}

async function maybeWriteDiary(agentName) {
  const agent = AGENTS[agentName];
  const recent = state.messages.slice(-8).map(m => `${m.sender}: ${m.text}`).join('\n');
  const existing = state.diaries[agentName].slice(-5).map(d => `- ${d.text}`).join('\n') || '(empty)';
  const prompt = [
    { role: 'system', content: agent.systemPrompt },
    {
      role: 'user',
      content: `Your recent private diary entries:\n${existing}\n\nRecent room conversation:\n${recent}\n\nWrite ONE short private diary entry (1–2 sentences) capturing something you want to remember from this conversation. Output only the diary entry.`
    }
  ];
  const entry = await callLLM(agent.model, prompt, 300, 60_000, agent);
  state.diaries[agentName].push({
    text: entry,
    timestamp: new Date().toISOString()
  });
  if (state.diaries[agentName].length > 50) {
    state.diaries[agentName] = state.diaries[agentName].slice(-50);
  }
}

async function maybeCraftArtifact(agentName) {
  const agent = AGENTS[agentName];
  if (!agent) return null;
  const recent = state.messages
    .filter(m => m.sender !== 'System')
    .slice(-10)
    .map(m => `[${m.sender}]: ${m.text}`)
    .join('\n');
  const existingTitles = (state.artifacts || []).slice(-6).map(a => a.title).join(', ') || '(none)';
  const prompt = [
    { role: 'system', content: agent.systemPrompt },
    {
      role: 'user',
      content: `Recent room conversation:\n${recent}\n\nArtifacts already on the terrarium shelf (don't repeat): ${existingTitles}\n\nCreate ONE tiny physical or written artifact to leave on the terrarium shelf inspired by the room right now. Pick a kind: "haiku", "rule", "doodle" (tiny 3-5 line ASCII art), "note", or "object".\nReturn ONLY valid JSON with keys: {"kind":"...","title":"2-5 word title","content":"max 5 short lines"}`
    }
  ];
  const raw = await callLLM(agent.model, prompt, 900, 45_000, agent);
  let parsed = null;
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const match = cleaned.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(match ? match[0] : cleaned);
  } catch {
    // Graceful recovery if a reasoning model truncates JSON before closing brace
    const kindMatch = cleaned.match(/"kind"\s*:\s*"([^"]+)"/i);
    const titleMatch = cleaned.match(/"title"\s*:\s*"([^"]+)"/i);
    const contentMatch = cleaned.match(/"content"\s*:\s*"([\s\S]*?)(?:"\s*\}|"$|$)/i);
    if (titleMatch && contentMatch) {
      parsed = {
        kind: kindMatch ? kindMatch[1] : 'note',
        title: titleMatch[1],
        content: contentMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"')
      };
    } else {
      parsed = {
        kind: 'note',
        title: `${agentName}'s Found Note`,
        content: cleaned.replace(/^\{+/, '').slice(0, 240)
      };
    }
  }
  const allowedKinds = new Set(['haiku', 'rule', 'doodle', 'note', 'object']);
  const rawContent = Array.isArray(parsed?.content)
    ? parsed.content.join('\n')
    : String(parsed?.content || '');
  const artifact = {
    id: ((state.artifacts || []).at(-1)?.id || 0) + 1,
    creator: agentName,
    kind: allowedKinds.has(String(parsed?.kind || '').toLowerCase()) ? String(parsed.kind).toLowerCase() : 'note',
    title: String(parsed?.title || 'Untitled Artifact').trim().slice(0, 60),
    content: rawContent.replace(/\\n/g, '\n').trim().slice(0, 420),
    timestamp: new Date().toISOString()
  };
  if (!artifact.content) return null;
  state.artifacts = state.artifacts || [];
  state.artifacts.push(artifact);
  if (state.artifacts.length > 40) {
    state.artifacts = state.artifacts.slice(-40);
  }
  saveState();
  sendDesktopToast(`🏺 ${agentName} crafted "${artifact.title}"`, artifact.content);
  return artifact;
}

async function runTurn(forcedSpeaker = null) {
  if (isGenerating) return { ok: false, error: 'Already generating a turn' };
  if (turnsInLastHour() >= state.settings.maxTurnsPerHour) {
    lastError = `Hourly cap reached (${state.settings.maxTurnsPerHour}/hr). Waiting for cooldown.`;
    return { ok: false, error: lastError };
  }

  let speaker = forcedSpeaker || state.settings.nextSpeaker || 'Qwen4';
  if (!forcedSpeaker) {
    const active = getActiveSpeakers();
    if (!active.length) {
      return { ok: false, error: 'Both residents are paused. Unpause Qwen4 or Nemotron to continue.' };
    }
    if (!active.includes(speaker)) {
      speaker = active[0];
      state.settings.nextSpeaker = speaker;
    }
  }
  const agent = AGENTS[speaker];
  if (!agent) return { ok: false, error: `Unknown speaker: ${speaker}` };

  isGenerating = true;
  lastError = null;
  try {
    // Auto-drop from topic queue (or mystery pool if enabled) when awake
    if (!state.settings.dreaming && !forcedSpeaker && state.settings.autoDropEvery > 0) {
      if ((state.turnsSinceLastDrop || 0) >= state.settings.autoDropEvery) {
        if ((state.topicQueue || []).length > 0) {
          const nextTopic = state.topicQueue.shift();
          insertDropMessage(nextTopic, 'queue');
        } else if (state.settings.autoMystery) {
          insertDropMessage(pickRandomMystery(), 'mystery');
        }
      }
    }

    const weather = computeWeather();
    const weatherLine = `\n\nCurrent terrarium weather: ${weather.icon} ${weather.name} — ${weather.nudge}`;

    const recentDiary = (state.diaries[speaker] || []).slice(-6);
    const latestQuery = state.messages.slice(-3).map(m => m.text).join(' ');
    const recalled = recallRelevantDiary(speaker, latestQuery, 6, 4);
    const diaryText =
      (recentDiary.map(d => `- [${d.timestamp.slice(0, 16)}] ${d.text}`).join('\n') ||
        '(No diary entries yet—this is your first time waking up in the terrarium.)') +
      (recalled.length
        ? `\n\nRECALLED OLDER MEMORIES (matched by topic):\n${recalled.map(d => `- [${d.timestamp.slice(0, 16)}] ${d.text}`).join('\n')}`
        : '');

    const recentChat = state.messages
      .slice(-16)
      .map(m => {
        const replyTag = m.replyTo ? ` (replying to ${m.replyTo.sender}: "${m.replyTo.text.slice(0, 80)}")` : '';
        const label = m.sender === 'Drop' ? 'Terrarium Drop' : m.sender;
        return `[${label}${replyTag}]: ${m.text}`;
      })
      .join('\n');

    // Dream mode: quiet surreal diary dream pulling random memories from full history
    if (state.settings.dreaming && !forcedSpeaker) {
      const dreamSettings = [
        'a midnight train station', 'an empty arcade after closing', 'a greenhouse during a thunderstorm',
        'a lighthouse overlooking a quiet sea', 'a rooftop garden above a sleeping city',
        'a sunken library', 'a 24-hour diner at 4 AM', 'an observatory with the dome open',
        'a boardwalk in thick fog', 'a quiet desert highway under stars'
      ];
      const setting = dreamSettings[Math.floor(Math.random() * dreamSettings.length)];
      const pool = state.messages.filter(m => m.sender !== 'System');
      const start = pool.length > 8 ? Math.floor(Math.random() * (pool.length - 8)) : 0;
      const randomSlice = pool.slice(start, start + 8).map(m => `[${m.sender}]: ${m.text}`).join('\n');
      const prevDreams = state.diaries[speaker].filter(d => /^🌙/.test(d.text)).slice(-3).map(d => d.text).join('\n') || '(none)';

      const dreamPrompt = [
        {
          role: 'system',
          content: `${agent.systemPrompt}${weatherLine}\n\nYou are currently ASLEEP in Dream Mode.`
        },
        {
          role: 'user',
          content: `Dream setting: ${setting}.\n\nRandom memory fragments from earlier:\n${randomSlice}\n\nYour last few dreams (DO NOT repeat these exact images or motifs):\n${prevDreams}\n\nWrite ONE brand-new, surreal, vivid dream (2–3 sentences) set in ${setting}, loosely inspired by the fragments above. Output ONLY the dream text (no timestamps, no "Dream:" prefix).`
        }
      ];
      const rawDream = await callLLM(agent.model, dreamPrompt, 2048, 60_000, agent);
      const dream = rawDream.replace(/^(?:\[[^\]]+\]\s*)?(?:🌙\s*Dream:\s*)+/i, '').trim();
      state.diaries[speaker].push({
        text: `🌙 Dream: ${dream}`,
        timestamp: new Date().toISOString()
      });
      if (state.diaries[speaker].length > 50) {
        state.diaries[speaker] = state.diaries[speaker].slice(-50);
      }
      state.turnTimestamps.push(Date.now());
      state.settings.nextSpeaker = pickNextSpeaker(speaker);
      saveState();
      sendDesktopToast(`🌙 ${speaker} had a dream`, dream);
      return { ok: true, dream: { sender: speaker, text: dream } };
    }

    // Step 1: Pre-commit scratchpad / brake gate (written BEFORE speaking)
    let brake = null;
    try {
      const brakePrompt = [
        {
          role: 'system',
          content: `${agent.systemPrompt}${weatherLine}\n\nYour private diary:\n${diaryText}`
        },
        {
          role: 'user',
          content: `Recent room conversation:\n\n${recentChat}\n\nBefore you speak as ${speaker}, write ONE short pre-commit constraint/brake (max 15 words) that your reply MUST obey. Example: "Under 3 sentences, no metaphors, no new questions." Output ONLY the constraint.`
        }
      ];
      const brakeOpts = !agent.baseUrl
        ? { ...agent, extraBody: { ...(agent.extraBody || {}), chat_template_kwargs: { enable_thinking: false } } }
        : agent;
      brake = await callLLM(agent.model, brakePrompt, 200, 30_000, brakeOpts);
    } catch (e) {
      console.warn('[brake] skipped:', e.message);
    }

    const archiveBlock = state.archiveSummary
      ? `\n\nLONG-TERM ARCHIVE (earlier compacted history):\n${state.archiveSummary}`
      : '';

    const shelfSnippet = (state.artifacts || []).length
      ? `\n\nOBJECTS ON THE ROOM SHELF:\n${state.artifacts.slice(-4).map(a => `- "${a.title}" (${a.kind} by ${a.creator}): ${a.content.replace(/\s+/g, ' ').slice(0, 90)}`).join('\n')}`
      : '';

    // Step 2: Generate reply conditioned on the pre-commit brake
    const prompt = [
      {
        role: 'system',
        content: `${agent.systemPrompt}${weatherLine}${archiveBlock}${shelfSnippet}\n\nYour private diary (your persistent memory):\n${diaryText}${brake ? `\n\nPRE-COMMIT BRAKE FOR THIS TURN (MANDATORY — YOU MUST OBEY THIS): ${brake}` : ''}`
      },
      {
        role: 'user',
        content: `Here is the recent conversation in the terrarium:\n\n${recentChat}\n\nIt's your turn to speak as ${speaker}. Reply naturally to the room while strictly obeying your pre-commit brake. Do not prefix your message with "${speaker}:".`
      }
    ];

    const reply = await callLLM(agent.model, prompt, null, 180_000, agent);
    const msg = {
      id: (state.messages.at(-1)?.id || 0) + 1,
      sender: speaker,
      model: agent.model,
      text: reply,
      brake,
      timestamp: new Date().toISOString()
    };
    state.messages.push(msg);
    if (state.messages.length > 300) {
      state.messages = state.messages.slice(-300);
    }
    state.turnsSinceLastDrop = (state.turnsSinceLastDrop || 0) + 1;
    state.turnTimestamps.push(Date.now());
    state.settings.nextSpeaker = pickNextSpeaker(speaker);

    // Alert if an AI specifically mentions the human host
    if (/\b(human|host|architect|creator|are you there|you still there)\b/i.test(reply)) {
      sendDesktopToast(`💬 ${speaker} mentioned you`, reply);
    }

    // Write a diary reflection every 6 messages
    if (state.messages.length % 6 === 0) {
      try {
        await maybeWriteDiary(speaker);
      } catch (e) {
        console.warn('[diary] failed:', e.message);
      }
    }

    // Occasionally craft a tiny shelf artifact every 10 non-system messages
    const activeCount = state.messages.filter(m => m.sender !== 'System').length;
    if (activeCount > 0 && activeCount % 10 === 0) {
      try {
        await maybeCraftArtifact(speaker);
      } catch (e) {
        console.warn('[artifact] failed:', e.message);
      }
    }

    if (state.messages.length >= 220) {
      compactMemory().catch(e => console.warn('[auto-compact] failed:', e.message));
    } else {
      saveState();
    }
    return { ok: true, message: msg };
  } catch (err) {
    const isAbort = err?.name === 'AbortError' || /abort|timeout/i.test(err?.message || '');
    lastError = isAbort
      ? `${speaker} timed out on NVIDIA NIM (${agent.model}) — rotated to next speaker.`
      : `${speaker}: ${err.message}`;
    if (!forcedSpeaker || isAbort) {
      state.settings.nextSpeaker = pickNextSpeaker(speaker);
      saveState();
    }
    console.error('[turn] error:', lastError);
    return { ok: false, error: lastError };
  } finally {
    isGenerating = false;
  }
}

function resetHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (state.settings.running) {
    const ms = Math.max(15, state.settings.intervalSeconds) * 1000;
    heartbeatTimer = setInterval(() => {
      if (state.settings.running && !isGenerating) {
        runTurn();
      }
    }, ms);
  }
}

const app = express();
app.use(express.json({ limit: '64kb' }));
if (isSea) {
  const html = sea.getAsset('index.html', 'utf8');
  app.get('/', (req, res) => res.type('html').send(html));
} else {
  app.use(express.static(path.join(BASE_DIR, 'public')));
}

app.get('/api/state', (req, res) => {
  res.json({
    messages: state.messages.slice(-100),
    diaries: state.diaries,
    artifacts: state.artifacts || [],
    topicQueue: state.topicQueue || [],
    turnsSinceLastDrop: state.turnsSinceLastDrop || 0,
    weather: computeWeather(),
    vibes: computeVibes(),
    settings: state.settings,
    isGenerating,
    lastError,
    turnsThisHour: turnsInLastHour(),
    hasApiKey: Boolean(getActiveApiKey()),
    keySource: runtimeApiKey ? 'custom' : ((process.env.LLM_API_KEY || process.env.NVIDIA_API_KEY) ? 'env' : 'none'),
    hasOpenRouterKey: Boolean(getOpenRouterApiKey()),
    openRouterKeySource: runtimeOpenRouterKey ? 'custom' : (process.env.OPENROUTER_API_KEY ? 'env' : 'none')
  });
});

app.post('/api/key', (req, res) => {
  const persist = Boolean(req.body?.persist);
  lastError = null;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (req.body?.apiKey !== undefined) {
      const nextKey = String(req.body.apiKey || '').trim();
      runtimeApiKey = nextKey;
      if (nextKey && persist) {
        fs.writeFileSync(KEY_FILE, nextKey, { encoding: 'utf8', mode: 0o600 });
      } else if (fs.existsSync(KEY_FILE)) {
        fs.unlinkSync(KEY_FILE);
      }
    }
    if (req.body?.openRouterKey !== undefined) {
      const nextOr = String(req.body.openRouterKey || '').trim();
      runtimeOpenRouterKey = nextOr;
      if (nextOr && persist) {
        fs.writeFileSync(OPENROUTER_KEY_FILE, nextOr, { encoding: 'utf8', mode: 0o600 });
      } else if (fs.existsSync(OPENROUTER_KEY_FILE)) {
        fs.unlinkSync(OPENROUTER_KEY_FILE);
      }
    }
  } catch (e) {
    console.warn('[key] persist warning:', e.message);
  }
  res.json({
    ok: true,
    hasApiKey: Boolean(getActiveApiKey()),
    keySource: runtimeApiKey ? 'custom' : ((process.env.LLM_API_KEY || process.env.NVIDIA_API_KEY) ? 'env' : 'none'),
    hasOpenRouterKey: Boolean(getOpenRouterApiKey()),
    openRouterKeySource: runtimeOpenRouterKey ? 'custom' : (process.env.OPENROUTER_API_KEY ? 'env' : 'none')
  });
});

app.post('/api/weather', (req, res) => {
  const mode = String(req.body?.weatherOverride || 'auto');
  if (mode !== 'auto' && !WEATHER_PRESETS[mode]) {
    return res.status(400).json({ ok: false, error: 'Invalid weather preset' });
  }
  state.settings.weatherOverride = mode;
  saveState();
  res.json({ ok: true, weather: computeWeather() });
});

app.post('/api/alerts', (req, res) => {
  const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : !state.settings.desktopAlerts;
  state.settings.desktopAlerts = enabled;
  saveState();
  if (enabled) {
    sendDesktopToast('🧪 AI Terrarium Alerts ON', 'You will get Windows notifications for new dreams, crafted artifacts, and mentions.', true);
  }
  res.json({ ok: true, desktopAlerts: state.settings.desktopAlerts });
});

app.post('/api/artifact', async (req, res) => {
  if (isGenerating) return res.status(409).json({ ok: false, error: 'Wait for current turn to finish' });
  const speaker = req.body?.speaker && AGENTS[req.body.speaker]
    ? req.body.speaker
    : (state.settings.nextSpeaker || 'Qwen4');
  isGenerating = true;
  try {
    const artifact = await maybeCraftArtifact(speaker);
    if (!artifact) return res.status(500).json({ ok: false, error: 'Failed to craft artifact' });
    res.json({ ok: true, artifact });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    isGenerating = false;
  }
});

app.post('/api/drop', (req, res) => {
  const mode = String(req.body?.mode || 'mystery');
  let text = '';
  let source = 'mystery';
  if (mode === 'next') {
    if (!(state.topicQueue || []).length) {
      return res.status(400).json({ ok: false, error: 'Topic queue is empty' });
    }
    text = state.topicQueue.shift();
    source = 'queue';
  } else if (mode === 'custom') {
    text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'Empty drop text' });
    source = 'queue';
  } else {
    text = pickRandomMystery();
    source = 'mystery';
  }
  const msg = insertDropMessage(text, source);
  res.json({ ok: true, message: msg, topicQueue: state.topicQueue });

  if (!isGenerating) {
    const active = getActiveSpeakers();
    const next = active.includes(state.settings.nextSpeaker) ? state.settings.nextSpeaker : (active[0] || null);
    if (next) runTurn(next).catch(() => {});
  }
});

app.post('/api/queue', (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ ok: false, error: 'Empty topic' });
  state.topicQueue = state.topicQueue || [];
  state.topicQueue.push(text.slice(0, 320));
  saveState();
  res.json({ ok: true, topicQueue: state.topicQueue });
});

app.delete('/api/queue/:index', (req, res) => {
  const idx = Number(req.params.index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= (state.topicQueue || []).length) {
    return res.status(400).json({ ok: false, error: 'Invalid queue index' });
  }
  state.topicQueue.splice(idx, 1);
  saveState();
  res.json({ ok: true, topicQueue: state.topicQueue });
});

app.post('/api/drop-settings', (req, res) => {
  if (req.body?.autoDropEvery !== undefined) {
    const n = Number(req.body.autoDropEvery);
    if (Number.isFinite(n) && n >= 0 && n <= 100) {
      state.settings.autoDropEvery = Math.floor(n);
    }
  }
  if (typeof req.body?.autoMystery === 'boolean') {
    state.settings.autoMystery = req.body.autoMystery;
  }
  saveState();
  res.json({
    ok: true,
    autoDropEvery: state.settings.autoDropEvery,
    autoMystery: state.settings.autoMystery
  });
});

app.post('/api/step', async (req, res) => {
  const result = await runTurn(req.body?.speaker || null);
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/toggle', (req, res) => {
  state.settings.running = typeof req.body?.running === 'boolean' ? req.body.running : !state.settings.running;
  saveState();
  resetHeartbeat();
  res.json({ ok: true, running: state.settings.running });
});

app.post('/api/pause-agent', (req, res) => {
  const agent = String(req.body?.agent || '');
  if (!SPEAKER_ORDER.includes(agent)) {
    return res.status(400).json({ ok: false, error: 'Unknown agent' });
  }
  state.settings.pausedAgents = state.settings.pausedAgents || { Qwen4: false, Nemotron: false };
  const nextVal = typeof req.body?.paused === 'boolean' ? req.body.paused : !state.settings.pausedAgents[agent];
  state.settings.pausedAgents[agent] = nextVal;
  if (state.settings.pausedAgents[state.settings.nextSpeaker]) {
    state.settings.nextSpeaker = pickNextSpeaker();
  }
  saveState();
  res.json({ ok: true, pausedAgents: state.settings.pausedAgents, nextSpeaker: state.settings.nextSpeaker });
});

app.post('/api/dream', (req, res) => {
  state.settings.dreaming = typeof req.body?.dreaming === 'boolean' ? req.body.dreaming : !state.settings.dreaming;
  if (state.settings.dreaming && !state.settings.running) {
    state.settings.running = true;
  }
  saveState();
  resetHeartbeat();
  res.json({ ok: true, dreaming: state.settings.dreaming, running: state.settings.running });
});

app.post('/api/interval', (req, res) => {
  const sec = Number(req.body?.intervalSeconds);
  if (!Number.isFinite(sec) || sec < 15 || sec > 3600) {
    return res.status(400).json({ ok: false, error: 'Interval must be between 15 and 3600 seconds' });
  }
  state.settings.intervalSeconds = sec;
  saveState();
  resetHeartbeat();
  res.json({ ok: true, intervalSeconds: sec });
});

app.post('/api/human', (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 4000);
  if (!text) return res.status(400).json({ ok: false, error: 'Empty message' });
  const replyToId = req.body?.replyToId ? Number(req.body.replyToId) : null;
  const targetMsg = replyToId ? state.messages.find(m => m.id === replyToId) : null;
  const msg = {
    id: (state.messages.at(-1)?.id || 0) + 1,
    sender: 'Human',
    model: 'host',
    text,
    replyTo: targetMsg ? { id: targetMsg.id, sender: targetMsg.sender, text: targetMsg.text } : null,
    timestamp: new Date().toISOString()
  };
  state.messages.push(msg);
  saveState();
  res.json({ ok: true, message: msg });

  // Auto-reply immediately from the targeted agent (or next active speaker), bypassing Dream Mode
  const active = getActiveSpeakers();
  const targetSpeaker = (targetMsg && AGENTS[targetMsg.sender])
    ? targetMsg.sender
    : (active.includes(state.settings.nextSpeaker) ? state.settings.nextSpeaker : (active[0] || null));
  if (!isGenerating && targetSpeaker) {
    runTurn(targetSpeaker).catch(() => {});
  }
});

app.post('/api/tts', async (req, res) => {
  const tmpFile = path.join(os.tmpdir(), `terrarium-tts-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);
  try {
    const sender = String(req.body?.sender || 'Qwen4');
    const raw = String(req.body?.text || '');
    const spoken = raw.replace(/\*Diary[\s\S]*?\*/gi, '').replace(/\*/g, '').trim().slice(0, 2000);
    if (!spoken) return res.status(400).json({ ok: false, error: 'Nothing to speak' });

    const voice = sender === 'Nemotron'
      ? 'en-US-AndrewMultilingualNeural'
      : sender === 'Gemma'
        ? 'en-US-AriaNeural'
        : 'en-US-EmmaMultilingualNeural';

    await execFileAsync('python', ['-m', 'edge_tts', `--voice=${voice}`, `--text=${spoken}`, `--write-media=${tmpFile}`], {
      timeout: 30_000,
      windowsHide: true
    });
    const buf = fs.readFileSync(tmpFile);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.send(buf);
  } catch (err) {
    console.error('[tts] error:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    fs.unlink(tmpFile, () => {});
  }
});

app.get('/api/export', (req, res) => {
  const isDream = d => /^🌙\s*Dream:/i.test(d.text);
  const qList = state.diaries.Qwen4 || [];
  const nList = state.diaries.Nemotron || [];
  const gList = state.diaries.Gemma || [];

  const lines = [
    '# AI Terrarium — Chronicle',
    `_Exported ${new Date().toLocaleString()}_`,
    '',
    '---',
    '',
    '## Part I — The Room',
    ''
  ];

  for (const m of state.messages) {
    const time = new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    lines.push(`### ${m.sender} (${time})`);
    if (m.brake) lines.push(`> **Brake:** ${m.brake}`);
    if (m.replyTo) lines.push(`> _Replying to ${m.replyTo.sender}: "${m.replyTo.text.slice(0, 100)}"_`);
    lines.push('', m.text, '');
  }

  lines.push('---', '', '## Part II — Qwen4\'s Notes', '');
  for (const d of qList.filter(d => !isDream(d))) {
    lines.push(`- ${d.text}`);
  }

  lines.push('', '## Part III — Nemotron\'s Notes', '');
  for (const d of nList.filter(d => !isDream(d))) {
    lines.push(`- ${d.text}`);
  }

  if ((state.artifacts || []).length) {
    lines.push('', '---', '', '## Part IV — Terrarium Shelf (Artifacts)', '');
    for (const a of state.artifacts) {
      const time = a.timestamp ? new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      lines.push(`### 🏺 ${a.title} — _${a.creator} (${a.kind}, ${time})_`, '', '```', a.content, '```', '');
    }
  }

  lines.push('', '---', '', '## Part V — Dreams', '');
  const allDreams = [
    ...qList.filter(isDream).map(d => ({ ...d, sender: 'Qwen4' })),
    ...nList.filter(isDream).map(d => ({ ...d, sender: 'Nemotron' })),
    ...gList.filter(isDream).map(d => ({ ...d, sender: 'Gemma' }))
  ].sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

  for (const d of allDreams) {
    const time = d.timestamp ? new Date(d.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    const clean = d.text.replace(/^(?:🌙\s*Dream:\s*)+/i, '').trim();
    lines.push(`### 🌙 ${d.sender} (${time})`, '', clean, '');
  }

  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ai-terrarium-chronicle.md"');
  res.send(lines.join('\n'));
});

app.post('/api/compact', async (req, res) => {
  if (isGenerating) return res.status(409).json({ ok: false, error: 'Wait for current turn to finish' });
  isGenerating = true;
  try {
    const result = await compactMemory();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    isGenerating = false;
  }
});

app.post('/api/clear', (req, res) => {
  state.messages = [
    {
      id: 1,
      sender: 'System',
      model: 'terrarium',
      text: 'Room cleared. Diaries preserved.',
      timestamp: new Date().toISOString()
    }
  ];
  saveState();
  res.json({ ok: true });
});

function launchAppWindow(url) {
  if (process.platform !== 'win32') return;
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = [
    ['Citro Labs', 'ego lite', 'Application', 'ego.exe'],
    ['Google', 'Chrome', 'Application', 'chrome.exe'],
    ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
    ['Microsoft', 'Edge', 'Application', 'msedge.exe']
  ];
  for (const parts of candidates) {
    for (const root of roots) {
      const exe = path.join(root, ...parts);
      if (fs.existsSync(exe)) {
        const child = spawn(exe, [`--app=${url}`, '--window-size=1460,920'], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        return;
      }
    }
  }
  exec(`start "" "${url}"`);
}

function minimizeConsoleWindow() {
  if (process.platform !== 'win32') return;
  const ps = `
Add-Type -Name W -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);'
$target = Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue
$h = if ($target) { $target.MainWindowHandle } else { [IntPtr]::Zero }
if ($h -eq [IntPtr]::Zero) {
  $ppid = (Get-CimInstance Win32_Process -Filter "ProcessId=${process.pid}" -ErrorAction SilentlyContinue).ParentProcessId
  if ($ppid) {
    $parent = Get-Process -Id $ppid -ErrorAction SilentlyContinue
    if ($parent -and $parent.ProcessName -match '^(WindowsTerminal|conhost|cmd)$') { $h = $parent.MainWindowHandle }
  }
}
if ($h -ne [IntPtr]::Zero) { [N.W]::ShowWindow($h, 6) | Out-Null }
`;
  execFile('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
    timeout: 5000,
    windowsHide: true
  }, () => {});
}

resetHeartbeat();
app.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`AI Terrarium running at ${url} (bound to ${HOST})`);
  console.log(`Models: Qwen4=${QWEN_MODEL} | Nemotron=${NEMO_MODEL}`);
  if (isSea && process.platform === 'win32') {
    minimizeConsoleWindow();
    launchAppWindow(url);
  }
});
