const ACTIONS = [
  ["approach", ["approach", "approaches", "approaching", "come closer", "comes closer", "move closer", "moves closer", "walk toward", "walks toward", "نزدیک می‌شود", "نزدیک میشود", "نزدیک میشه", "به سمتش می‌رود", "به سمتش میره"]],
  ["retreat", ["retreat", "retreats", "retreating", "back away", "backs away", "step back", "steps back", "moves away", "عقب می‌رود", "عقب میرود", "عقب می‌کشد", "عقب میکشد", "دور می‌شود", "دور میشود"]],
  ["walk", ["walk", "walking", "walks", "راه می‌رود", "راه میره", "قدم می‌زند", "قدم میزند"]],
  ["run", ["run", "running", "runs", "می‌دود", "میدود", "دویدن"]],
  ["jump", ["jump", "jumping", "jumps", "می‌پرد", "میپرد", "پرش"]],
  ["wave", ["wave", "waving", "waves", "دست تکان"]],
  ["talk", ["talk", "talks", "speaks", "says", "گفت", "می‌گوید", "میگوید", "صحبت می‌کند", "صحبت میکند"]],
  ["look", ["look", "looks", "looking", "نگاه می‌کند", "نگاه میکند", "اطراف را نگاه"]],
  ["turn", ["turn", "turns", "turning", "می‌چرخد", "میچرخد", "برمی‌گردد", "برمیگردد"]],
  ["nod", ["nod", "nods", "nodding", "nods head", "سر تکان می‌دهد", "سر تکان میدهد", "تأیید می‌کند"]],
  ["shake", ["shake head", "shakes head", "shaking head", "سر را به نشانه مخالفت تکان", "سرش را به چپ و راست تکان", "سر تکان می‌دهد و مخالفت", "سر تکان میدهد و مخالفت"]],
  ["listen", ["listen", "listens", "listening", "گوش می‌دهد", "گوش میدهد", "با دقت گوش"]],
  ["point", ["point", "points", "pointing", "اشاره می‌کند", "اشاره میکند", "با انگشت نشان"]],
  ["reach", ["reach", "reaches", "reaching", "reach for", "reaches for", "reaching toward", "دست دراز می‌کند", "دست دراز میکند", "دستش را دراز می‌کند", "دستش را دراز میکند", "دستش را به سمت", "دست خود را به سمت", "به سمتش دست می‌برد", "به سمتش دست میبرد"]],
  ["offer", ["offer", "offers", "offering", "hand over", "hands over", "gives", "give", "تعارف می‌کند", "تعارف میکند", "می‌دهد", "میدهد", "به او می‌دهد", "به او میدهد"]],
  ["receive", ["receive", "receives", "receiving", "accepts", "takes", "take", "می‌گیرد", "میگیرد", "دریافت می‌کند", "دریافت میکند", "از او می‌گیرد", "از او میگیرد"]],
  ["surprise", ["surprise", "surprised", "gasps", "startled", "متعجب", "تعجب می‌کند", "تعجب میکند", "وحشت‌زده", "جا می‌خورد", "جا میخورد"]]
];

function normalize(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase()
    .replace(/[\u064A]/gu, "ی").replace(/[\u0643]/gu, "ک").replace(/[\u0640]/gu, "")
    .replace(/[_-]+/gu, " ").replace(/\s+/gu, " ").trim();
}

export function inferMotionType(beat) {
  if (!beat || typeof beat.content !== "string") return null;
  if (beat.kind === "dialogue") return "talk";
  const content = normalize(beat.content);
  // Emotion/reaction phrases take precedence over generic verbs such as "looks".
  const surpriseWords = ACTIONS.find(([type]) => type === "surprise")[1];
  if (surpriseWords.some(word => content.includes(normalize(word)))) return "surprise";
  return ACTIONS.find(([, words]) => words.some(word => content.includes(normalize(word))))?.[0] ?? null;
}

function classify(bones) {
  const groups = { thighs: [], shins: [], footTargets: [], arms: [], forearms: [], hands: [], eyes: [], head: [], torso: [], hips: [], roots: [], jaw: [] };
  for (const bone of bones) {
    const n = normalize(bone.name);
    if (/foot[- ]?target|ankle[- ]?target|paw[- ]?target/u.test(n)) groups.footTargets.push(bone);
    else if (/jaw|mouth|چانه|فک/u.test(n)) groups.jaw.push(bone);
    else if (/(?:^| )(?:eye|eyes|pupil|iris)(?: |$)|چشم/u.test(n)) groups.eyes.push(bone);
    else if (/forearm|lower arm|ساعد/u.test(n)) groups.forearms.push(bone);
    else if (/hand|wrist|دست/u.test(n) && !/upper|arm/u.test(n)) groups.hands.push(bone);
    else if (/thigh|upper leg|leg upper|ران/u.test(n)) groups.thighs.push(bone);
    else if (/shin|calf|lower leg|ساق/u.test(n)) groups.shins.push(bone);
    else if (/upper arm|arm|بازو/u.test(n)) groups.arms.push(bone);
    else if (/head|سر/u.test(n)) groups.head.push(bone);
    else if (/torso|chest|spine|body|سینه|تنه/u.test(n)) groups.torso.push(bone);
    else if (/hip|pelvis|لگن/u.test(n)) groups.hips.push(bone);
    else if (/(?:^| )(?:root|root bone|root motion|character root|skeleton root)(?: |$)/u.test(n)) groups.roots.push(bone);
  }
  return groups;
}

function sideSign(bone, index) {
  const n = normalize(bone.name);
  if (/front|left|چپ|(?:^| )l$/u.test(n)) return 1;
  if (/back|right|راست|(?:^| )r$/u.test(n)) return -1;
  return index % 2 ? -1 : 1;
}

function valueAt(bone, property, offset) {
  const initial = Number(bone[property]);
  return Number(((Number.isFinite(initial) ? initial : 0) + offset).toFixed(4));
}

function makeTimeline(bone, property, duration, points) {
  return {
    boneId: bone.id,
    property,
    keys: points.map(([fraction, offset]) => ({
      time: Number((fraction * duration).toFixed(4)),
      value: valueAt(bone, property, offset),
      curve: "easeInOut"
    }))
  };
}

function cycle(amplitude, phase = 0) {
  return Array.from({ length: 5 }, (_, i) => {
    const t = i / 4;
    return [t, amplitude * Math.sin(2 * Math.PI * t + phase)];
  });
}

export function buildProceduralMotion(beat, bones, title = "scenario", options = {}) {
  if (!Array.isArray(bones) || !bones.length) return null;
  const type = inferMotionType(beat);
  if (!type) return null;
  const g = classify(bones);
  const timelines = [];
  let duration = 1;
  const add = (items, property, pointsFor) => items.forEach((bone, index) => timelines.push(makeTimeline(bone, property, duration, pointsFor(bone, index))));
  const requireBones = (items, reason) => { if (!items.length) throw new Error(reason); };

  if (type === "walk" || type === "run" || type === "approach" || type === "retreat") {
    const ikDriven = g.footTargets.length >= 2;
    requireBones(ikDriven ? g.footTargets : g.thighs,
      ikDriven ? "IK locomotion requires at least two recognizable foot-target bones." : "Walk/run requires a recognizable thigh or upper-leg bone.");
    duration = type === "run" ? 0.72 : type === "approach" || type === "retreat" ? 1.35 : 1.2;
    const stride = type === "run" ? 34 : 23;
    if (ikDriven) {
      // If the rig has foot IK controls, animate the controls, never the bones
      // owned by the IK solver. This prevents the solver from fighting direct
      // thigh/shin keys and gives the planted foot a stable contact path.
      const left = g.footTargets.filter((bone, index) => sideSign(bone, index) > 0);
      const right = g.footTargets.filter((bone, index) => sideSign(bone, index) < 0);
      const forward = Math.sign(options.travelDirection ?? 1) || 1;
      const lift = type === "run" ? 25 : 12;
      const swing = type === "run" ? 18 : 12;
      // Eight-phase gait: toe-off, swing, heel strike and compression are
      // deliberately asymmetric; the planted foot holds near the ground.
      add(left.length ? left : [g.footTargets[0]], "x", () => [
        [0, 0], [0.12, -2 * forward], [0.28, swing * forward],
        [0.42, 3 * forward], [0.52, 0], [0.72, -swing * forward],
        [0.88, -3 * forward], [1, 0]
      ]);
      add(left.length ? left : [g.footTargets[0]], "y", () => [
        [0, 0], [0.12, 0], [0.28, lift], [0.42, lift * 0.55],
        [0.52, 0], [0.72, 0], [0.88, 0], [1, 0]
      ]);
      add(right.length ? right : [g.footTargets[1]], "x", () => [
        [0, 0], [0.12, 2 * forward], [0.28, -swing * forward],
        [0.42, -3 * forward], [0.52, 0], [0.72, swing * forward],
        [0.88, 3 * forward], [1, 0]
      ]);
      add(right.length ? right : [g.footTargets[1]], "y", () => [
        [0, 0], [0.12, 0], [0.28, 0], [0.42, 0],
        [0.52, 0], [0.72, lift], [0.88, lift * 0.55], [1, 0]
      ]);
    } else {
      add(g.thighs, "rotation", (bone, i) => cycle(stride, sideSign(bone, i) > 0 ? 0 : Math.PI));
      add(g.shins, "rotation", (bone, i) => {
        const kick = sideSign(bone, i) > 0 ? 1 : -1;
        return [[0, 0], [0.25, Math.max(0, kick) * (type === "run" ? 38 : 25)], [0.5, 0], [0.75, Math.max(0, -kick) * (type === "run" ? 38 : 25)], [1, 0]];
      });
    }
    add(g.arms, "rotation", (bone, i) => cycle(type === "run" ? 27 : 18, sideSign(bone, i) > 0 ? Math.PI : 0));
    add(g.forearms, "rotation", (bone, i) => cycle(type === "run" ? 11 : 7, sideSign(bone, i) > 0 ? 0 : Math.PI));
    add(g.hands, "rotation", (bone, i) => cycle(3, sideSign(bone, i) > 0 ? Math.PI : 0));
    add(g.torso, "rotation", () => [[0, 0], [0.12, type === "run" ? -5 : -3], [0.3, type === "run" ? 2 : 1], [0.5, 0], [0.72, type === "run" ? 3 : 2], [0.9, -1], [1, 0]]);
    // Pelvic counter-rotation and a soft compression/rebound sell weight transfer.
    add(g.hips, "rotation", () => [[0, 0], [0.22, 2.8], [0.48, -1.6], [0.72, 2.2], [1, 0]]);
    add(g.hips, "y", () => [[0, 0], [0.12, type === "run" ? -2 : -1], [0.28, type === "run" ? 7 : 3], [0.5, 0], [0.72, type === "run" ? 6 : 2.5], [0.9, -1], [1, 0]]);
    const inPlace = /in place|stationary|درجا|سر جایش/u.test(normalize(beat.content));
    // Prefer the imported character root so stage travel translates the complete rig.
    // Pelvis translation is only a fallback for rigs without a dedicated root.
    const explicitTravelRoot = options.travelRootId
      ? bones.filter(bone => bone.id === options.travelRootId)
      : [];
    const travelBones = explicitTravelRoot.length
      ? explicitTravelRoot
      : g.roots.length ? g.roots : g.hips;
    if (travelBones.length && !inPlace) {
      const requestedDirection = Math.sign(options.travelDirection ?? 1) || 1;
      // travelDirection is already the actor's world-space direction (including retreat inversion) when supplied by the character-aware planner. Do not invert retreat a second time.
      const direction = (type === "approach" || type === "retreat") ? requestedDirection : (/left|چپ/u.test(normalize(beat.content)) ? -1 : 1);
      const requestedDistance = Number(options.travelDistance);
      const distance = (type === "approach" || type === "retreat") && Number.isFinite(requestedDistance)
        ? Math.max(0, Math.min(type === "retreat" ? 140 : 105, requestedDistance))
        : (type === "run" ? 140 : type === "approach" || type === "retreat" ? 105 : 85);
      const travel = distance * direction;
      add(travelBones, "x", () => [[0, 0], [0.5, travel / 2], [1, travel]]);
    }
    // Head counter-motion reduces mechanical torso bob and keeps the gaze readable.
    add(g.head, "rotation", () => cycle(-2.5));
  } else if (type === "jump") {
    const ikDriven = g.footTargets.length >= 2;
    requireBones(ikDriven ? g.footTargets : [...g.thighs, ...g.hips], "Jump requires recognizable foot-target, thigh or hip bones.");
    duration = 1.15;
    if (ikDriven) {
      add(g.footTargets, "y", () => [[0, 0], [0.18, 12], [0.42, 30], [0.68, 28], [0.86, 8], [1, 0]]);
      add(g.footTargets, "x", (bone, i) => [[0, 0], [0.18, sideSign(bone, i) * -4], [0.42, sideSign(bone, i) * -8], [0.68, sideSign(bone, i) * -6], [0.86, 0], [1, 0]]);
    } else {
      const pose = [[0, 0], [0.18, 24], [0.42, -12], [0.68, -8], [0.86, 20], [1, 0]];
      add(g.thighs, "rotation", (bone, i) => pose.map(([t, v]) => [t, v * sideSign(bone, i)]));
      add(g.shins, "rotation", () => [[0, 0], [0.18, -28], [0.42, 16], [0.68, 12], [0.86, -24], [1, 0]]);
    }
    add(g.arms, "rotation", (bone, i) => [[0, 0], [0.18, -15 * sideSign(bone, i)], [0.42, 42 * sideSign(bone, i)], [0.68, 36 * sideSign(bone, i)], [0.86, -8 * sideSign(bone, i)], [1, 0]]);
    add(g.forearms, "rotation", (bone, i) => [[0, 0], [0.18, -10 * sideSign(bone, i)], [0.42, 24 * sideSign(bone, i)], [0.68, 18 * sideSign(bone, i)], [0.86, -4 * sideSign(bone, i)], [1, 0]]);
    add(g.torso, "rotation", () => [[0, 0], [0.18, -7], [0.42, 5], [0.68, 3], [0.86, -4], [1, 0]]);
    add(g.hips, "y", () => [[0, 0], [0.18, -5], [0.42, 25], [0.68, 25], [0.86, -4], [1, 0]]);
  } else if (type === "wave") {
    const candidates = [...g.arms, ...g.forearms, ...g.hands];
    requireBones(candidates, "Wave requires a recognizable arm, forearm or hand bone.");
    const chosenSide = sideSign(candidates[0], 0);
    const onChosenSide = items => items.filter((bone, index) => sideSign(bone, index) === chosenSide);
    duration = 1.4;
    add(onChosenSide(g.arms), "rotation", () => [[0, 0], [0.18, -38], [0.35, -48], [0.52, -45], [0.69, -50], [0.86, -42], [1, 0]]);
    add(onChosenSide(g.forearms), "rotation", () => [[0, 0], [0.18, -28], [0.35, -8], [0.52, -30], [0.69, -8], [0.86, -28], [1, 0]]);
    add(onChosenSide(g.hands), "rotation", () => [[0, 0], [0.18, 0], [0.35, 18], [0.52, -18], [0.69, 18], [0.86, -12], [1, 0]]);
  } else if (type === "talk") {
    requireBones([...g.jaw, ...g.head, ...g.torso], "Speaking gesture requires a recognizable jaw, head or torso bone.");
    duration = 1.2;
    const line = normalize(beat.content);
    const question = /[?؟]$/u.test(line);
    const emphatic = /[!！]$/u.test(line);
    const trailingPause = /(?:\\.\\.\\.|…|،|,)$/u.test(line);
    const mouth = emphatic ? 15 : question ? 11 : 12;
    const jawRhythm = trailingPause
      ? [[0, 0], [0.14, mouth], [0.3, 1], [0.48, mouth * 0.85], [0.62, 0], [0.78, 0], [0.88, mouth * 0.55], [1, 0]]
      : [[0, 0], [0.16, mouth], [0.32, 1], [0.48, mouth * 0.9], [0.64, 0], [0.8, mouth * 0.65], [1, 0]];
    add(g.jaw, "rotation", () => jawRhythm);
    const gaze = Math.sign(options.gazeDirection ?? 0) * 10;
    // Eye bones are optional. Keep their movement tiny so partner focus reads
    // without making the eyes jitter or overriding authored facial animation.
    add(g.eyes, "rotation", () => [[0, 0], [0.18, gaze * 0.12], [0.42, gaze * 0.2], [0.68, gaze * 0.16], [1, gaze * 0.2]]);
    const questionTilt = question ? -2.5 : 0;
    const emphasisNod = emphatic ? 2 : 0;
    // A speaker keeps their attention on the listener, with small head-led
    // phrasing accents rather than a metronomic head bob.
    add(g.head, "rotation", () => [[0, 0], [0.16, gaze * 0.35], [0.38, gaze * 0.75 + emphasisNod], [0.62, gaze * 0.55 + questionTilt], [0.82, gaze * 0.85 + questionTilt], [1, gaze + questionTilt]]);
    add(g.torso, "rotation", () => [[0, 0], [0.18, 0.7 + gaze * 0.1], [0.4, -0.8 + gaze * 0.1], [0.66, 1.1 + gaze * 0.1], [0.86, 0.2], [1, 0]]);
    // One restrained, asymmetric hand beat makes speech feel conversational.
    // It is intentionally optional for minimal rigs and never forces both arms.
    if (g.arms.length) {
      const preferred = Math.sign(options.gestureDirection ?? options.gazeDirection ?? 1) || 1;
      const candidates = g.arms.filter((bone, index) => sideSign(bone, index) === preferred);
      const arm = candidates[0] ?? g.arms[0];
      const side = sideSign(arm, g.arms.indexOf(arm));
      const related = items => items.filter((bone, index) => sideSign(bone, index) === side);
      const accent = emphatic ? 8 : question ? 5 : 4;
      add([arm], "rotation", () => [[0, 0], [0.2, -accent * 0.35], [0.42, accent], [0.66, accent * 0.55], [0.84, -accent * 0.15], [1, 0]]);
      add(related(g.forearms), "rotation", () => [[0, 0], [0.2, -2], [0.42, -accent * 0.7], [0.66, -accent * 0.35], [0.84, 1], [1, 0]]);
      add(related(g.hands), "rotation", () => [[0, 0], [0.2, 1], [0.42, 3], [0.66, 2], [0.84, -1], [1, 0]]);
    }
  } else if (type === "look") {
    requireBones([...g.head, ...g.torso], "Look-around requires a recognizable head or torso bone.");
    duration = 1.25;
    const gaze = Math.sign(options.gazeDirection ?? 0) * 10;
    add(g.head, "rotation", () => [[0, 0], [0.22, gaze || 18], [0.48, gaze || -18], [0.74, gaze || 12], [1, gaze || 8]]);
    add(g.torso, "rotation", () => [[0, 0], [0.22, 3 + gaze * 0.12], [0.48, -3 + gaze * 0.12], [0.74, 2 + gaze * 0.12], [1, 2 + gaze * 0.12]]);
  } else if (type === "nod") {
    requireBones([...g.head, ...g.torso], "Nod requires a recognizable head or torso bone.");
    duration = 0.9;
    add(g.head, "rotation", () => [[0, 0], [0.2, 9], [0.42, -3], [0.64, 8], [0.82, 0], [1, 0]]);
    add(g.torso, "rotation", () => [[0, 0], [0.25, 1.5], [0.5, -0.8], [0.75, 1], [1, 0]]);
  } else if (type === "shake") {
    requireBones([...g.head, ...g.torso], "Head-shake reaction requires a recognizable head or torso bone.");
    duration = 0.9;
    add(g.head, "rotation", () => [[0, 0], [0.2, -11], [0.42, 10], [0.64, -8], [0.84, 5], [1, 0]]);
    add(g.torso, "rotation", () => [[0, 0], [0.25, -1.2], [0.5, 1], [0.75, -0.8], [1, 0]]);
  } else if (type === "listen") {
    requireBones([...g.head, ...g.torso], "Listening reaction requires a recognizable head or torso bone.");
    duration = 1.1;
    const gaze = Math.sign(options.gazeDirection ?? 0) * 7;
    // Listening is mostly still: a small head tilt, a delayed acknowledgement,
    // and a soft breath in the torso. Avoid busy arm motion while the partner speaks.
    add(g.head, "rotation", () => [[0, 0], [0.22, gaze - 2], [0.48, gaze - 4], [0.7, gaze - 1], [0.86, gaze + 2], [1, gaze]]);
    // The listener settles their eyes on the speaker, briefly acknowledges,
    // then returns to a calm held focus. No eye track is emitted on simple rigs.
    add(g.eyes, "rotation", () => [[0, 0], [0.2, gaze * 0.1], [0.48, gaze * 0.22], [0.72, gaze * 0.14], [1, gaze * 0.18]]);
    add(g.torso, "rotation", () => [[0, 0], [0.24, 0.5], [0.52, 1.1], [0.72, 0.6], [0.9, 0.2], [1, 0]]);
  } else if (type === "point") {
    const candidates = [...g.arms, ...g.forearms, ...g.hands];
    requireBones(candidates, "Pointing requires a recognizable arm, forearm or hand bone.");
    const chosenSide = sideSign(candidates[0], 0);
    const onChosenSide = items => items.filter((bone, index) => sideSign(bone, index) === chosenSide);
    duration = 0.95;
    add(onChosenSide(g.arms), "rotation", () => [[0, 0], [0.24, -24], [0.58, -30], [1, -28]]);
    add(onChosenSide(g.forearms), "rotation", () => [[0, 0], [0.24, -18], [0.58, -12], [1, -14]]);
    add(onChosenSide(g.hands), "rotation", () => [[0, 0], [0.24, 8], [0.58, 12], [1, 10]]);
    add(g.head, "rotation", () => [[0, 0], [0.35, Math.sign(options.gazeDirection ?? 0) * 7], [1, Math.sign(options.gazeDirection ?? 0) * 7]]);
  } else if (type === "reach") {
    const candidates = [...g.arms, ...g.forearms, ...g.hands];
    requireBones(candidates, "Reaching requires a recognizable arm, forearm or hand bone.");
    const chosenSide = sideSign(candidates[0], 0);
    const onChosenSide = items => items.filter((bone, index) => sideSign(bone, index) === chosenSide);
    duration = 1.05;
    // Extend smoothly, hold the reach, then ease back instead of implying a physical grab.
    add(onChosenSide(g.arms), "rotation", () => [[0, 0], [0.24, -18], [0.58, -34], [0.82, -30], [1, -8]]);
    add(onChosenSide(g.forearms), "rotation", () => [[0, 0], [0.24, -12], [0.58, -26], [0.82, -22], [1, -5]]);
    add(onChosenSide(g.hands), "rotation", () => [[0, 0], [0.24, 4], [0.58, 12], [0.82, 10], [1, 2]]);
    const gaze = Math.sign(options.gazeDirection ?? 0) * 8;
    add(g.head, "rotation", () => [[0, 0], [0.3, gaze], [0.65, gaze], [1, gaze * 0.6]]);
    add(g.torso, "rotation", () => [[0, 0], [0.3, gaze * 0.2], [0.65, gaze * 0.35], [1, 0]]);
  } else if (type === "offer" || type === "receive") {
    const candidates = [...g.arms, ...g.forearms, ...g.hands];
    requireBones(g.arms, type === "offer" ? "Offering requires a recognizable upper-arm bone." : "Receiving requires a recognizable upper-arm bone.");
    const chosenSide = sideSign(candidates[0], 0);
    const onChosenSide = items => items.filter((bone, index) => sideSign(bone, index) === chosenSide);
    duration = type === "offer" ? 1.25 : 1.1;
    const armPose = type === "offer" ? [[0, 0], [0.24, -18], [0.52, -30], [0.78, -28], [1, -24]] : [[0, 0], [0.22, -14], [0.5, -28], [0.76, -24], [1, -8]];
    const forearmPose = type === "offer" ? [[0, 0], [0.24, -22], [0.52, -38], [0.78, -36], [1, -32]] : [[0, 0], [0.22, -12], [0.5, -30], [0.76, -22], [1, -5]];
    const handPose = type === "offer" ? [[0, 0], [0.24, 16], [0.52, 28], [0.78, 26], [1, 24]] : [[0, 0], [0.22, 6], [0.5, 18], [0.76, 12], [1, 2]];
    add(onChosenSide(g.arms), "rotation", () => armPose);
    add(onChosenSide(g.forearms), "rotation", () => forearmPose);
    add(onChosenSide(g.hands), "rotation", () => handPose);
    const gaze = Math.sign(options.gazeDirection ?? 0) * (type === "offer" ? 9 : 7);
    add(g.head, "rotation", () => [[0, 0], [0.28, gaze], [0.7, gaze], [1, gaze * 0.7]]);
    add(g.torso, "rotation", () => [[0, 0], [0.3, gaze * 0.18], [0.7, gaze * 0.28], [1, 0]]);
  } else if (type === "surprise") {
    requireBones(g.head, "Surprise requires a recognizable head bone.");
    requireBones(g.torso, "Surprise requires a recognizable torso bone.");
    requireBones(g.arms, "Surprise requires a recognizable arm bone.");
    duration = 1.05;
    add(g.head, "rotation", () => [[0, 0], [0.16, -12], [0.38, 7], [0.68, 3], [1, 2]]);
    add(g.torso, "rotation", () => [[0, 0], [0.16, -7], [0.38, 4], [0.68, 1], [1, 0]]);
    add(g.arms, "rotation", (bone, i) => {
      const sign = sideSign(bone, i);
      return [[0, 0], [0.16, -34 * sign], [0.38, -48 * sign], [0.68, -28 * sign], [1, -12 * sign]];
    });
    add(g.forearms, "rotation", (bone, i) => [[0, 0], [0.16, -18 * sideSign(bone, i)], [0.38, -32 * sideSign(bone, i)], [0.68, -16 * sideSign(bone, i)], [1, -6 * sideSign(bone, i)]]);
  } else if (type === "turn") {
    requireBones([...g.torso, ...g.head], "Turn requires a recognizable torso or head bone.");
    duration = 1;
    add(g.torso, "rotation", () => [[0, 0], [0.35, 35], [0.7, -25], [1, 0]]);
    add(g.head, "rotation", () => [[0, 0], [0.35, -12], [0.7, 10], [1, 0]]);
  }

  // Acting polish: actions that do not already key the torso/head receive
  // a restrained anticipation and settle. Keep existing authored tracks intact.
  const hasTrack = (bone, property) => timelines.some(track => track.boneId === bone.id && track.property === property);
  if (!["walk", "run", "approach", "retreat", "jump"].includes(type)) {
    for (const bone of g.torso) {
      if (!hasTrack(bone, "rotation")) {
        const amount = type === "surprise" ? -3.5 : type === "offer" || type === "receive" || type === "reach" ? 2.2 : 1.4;
        add([bone], "rotation", () => [[0, 0], [0.16, -amount], [0.38, amount * 0.55], [0.7, amount * 0.25], [0.88, -amount * 0.12], [1, 0]]);
      }
    }
    for (const bone of g.head) {
      if (!hasTrack(bone, "rotation")) {
        const amount = type === "wave" || type === "point" ? 3.5 : 2;
        add([bone], "rotation", () => [[0, 0], [0.2, amount], [0.46, -amount * 0.45], [0.76, amount * 0.18], [1, 0]]);
      }
    }
  }

  if (!timelines.length) return null;
  const slug = normalize(title).replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/gu, "").slice(0, 24) || "scene";
  return { type, name: slug + "_auto_" + type, duration, timelines, ...(["approach", "retreat"].includes(type) ? { travelDirection: Math.sign(options.travelDirection ?? 1) || 1, travelDistance: Number.isFinite(Number(options.travelDistance)) ? Math.max(0, Math.min(type === "retreat" ? 140 : 105, Number(options.travelDistance))) : (type === "retreat" ? 105 : 105) } : {}) };
}
