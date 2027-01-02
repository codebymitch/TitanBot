function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffleWithCorrect(options, correctValue) {
  const unique = [...new Set(options.map((v) => String(v)))];
  let idx = 1;
  while (unique.length < 4) {
    const candidate = `${correctValue} (${idx++})`;
    if (!unique.includes(candidate)) unique.push(candidate);
  }
  const sliced = unique.slice(0, 4);
  if (!sliced.includes(String(correctValue))) {
    sliced[0] = String(correctValue);
  }
  for (let i = sliced.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [sliced[i], sliced[j]] = [sliced[j], sliced[i]];
  }
  return {
    choices: sliced,
    correctIndex: sliced.indexOf(String(correctValue)),
  };
}

const CURATED_PUZZLES = [
  {
    category: 'Logic',
    difficulty: 'Medium',
    prompt: 'A farmer has 17 sheep. All but 9 run away during a storm. How many sheep are left?',
    correct: '9',
    distractors: ['8', '17', '0'],
    explanation: '"All but 9" means 9 stayed behind.',
    rewardRange: [160, 240],
  },
  {
    category: 'Logic',
    difficulty: 'Hard',
    prompt: 'In a race, you overtake the person currently in 2nd place. What position are you in now?',
    correct: '2nd place',
    distractors: ['1st place', '3rd place', '4th place'],
    explanation: 'You took the spot of the runner who was in 2nd place, so you are now 2nd.',
    rewardRange: [180, 280],
  },
  {
    category: 'Riddle',
    difficulty: 'Medium',
    prompt: 'I speak without a mouth and hear without ears. I have no body, yet I come alive with wind. What am I?',
    correct: 'An echo',
    distractors: ['A shadow', 'A river', 'A bell'],
    explanation: 'An echo bounces sound without having a physical form.',
    rewardRange: [170, 260],
  },
  {
    category: 'Riddle',
    difficulty: 'Medium',
    prompt: 'The more you take away from me, the larger I grow. What am I?',
    correct: 'A hole',
    distractors: ['A bank balance', 'A mountain', 'A candle'],
    explanation: 'Digging more dirt out of a hole makes the hole bigger.',
    rewardRange: [160, 250],
  },
  {
    category: 'Riddle',
    difficulty: 'Hard',
    prompt: 'Cities without houses, mountains without trees, and water without fish. What am I?',
    correct: 'A map',
    distractors: ['A mirage', 'A desert', 'A painting'],
    explanation: 'A map draws cities, mountains, and oceans symbolically.',
    rewardRange: [200, 310],
  },
  {
    category: 'Logic',
    difficulty: 'Hard',
    prompt: 'If 5 machines take 5 minutes to make 5 widgets, how many minutes does it take 100 machines to make 100 widgets?',
    correct: '5 minutes',
    distractors: ['100 minutes', '20 minutes', '1 minute'],
    explanation: 'Each machine makes 1 widget in 5 minutes, so 100 machines working in parallel take 5 minutes.',
    rewardRange: [240, 360],
  },
  {
    category: 'Logic',
    difficulty: 'Hard',
    prompt: 'A bat and a ball cost 110 Coins total. The bat costs 100 Coins more than the ball. How much does the ball cost?',
    correct: '5 Coins',
    distractors: ['10 Coins', '15 Coins', '1 Coin'],
    explanation: 'Ball = 5, Bat = 105 (which is 100 more than 5), Total = 110.',
    rewardRange: [250, 380],
  },
  {
    category: 'Pattern',
    difficulty: 'Medium',
    prompt: 'What letter comes next in this sequence: **J, F, M, A, M, J, ?**',
    correct: 'J',
    distractors: ['A', 'S', 'N'],
    explanation: 'First letters of months: Jan, Feb, Mar, Apr, May, Jun, **Jul**.',
    rewardRange: [200, 320],
  },
  {
    category: 'Pattern',
    difficulty: 'Medium',
    prompt: 'What letter comes next in this sequence: **O, T, T, F, F, S, S, ?**',
    correct: 'E',
    distractors: ['N', 'T', 'S'],
    explanation: 'First letters of numbers: One, Two, Three, Four, Five, Six, Seven, **Eight**.',
    rewardRange: [210, 330],
  },
  {
    category: 'Logic',
    difficulty: 'Hard',
    prompt: 'Three light switches are outside a closed room with 3 bulbs inside. Flipping Switch 1 ON for 5 minutes, turning it OFF, and flipping Switch 2 ON lets you identify all 3 in 1 visit. Why?',
    correct: 'Bulb 1 is warm, Bulb 2 is lit, Bulb 3 is cold & dark',
    distractors: [
      'Bulb 2 flickers while Bulb 1 stays cool',
      'All 3 bulbs shine different colors',
      'It requires at least 2 visits to know',
    ],
    explanation: 'Temperature (warmth) plus light state (on/off) separates all 3 bulbs.',
    rewardRange: [260, 400],
  },
  {
    category: 'Word',
    difficulty: 'Medium',
    prompt: 'Which word becomes **shorter** when you add two letters to it?',
    correct: 'Short',
    distractors: ['Brief', 'Small', 'Tiny'],
    explanation: 'Short + "er" = Shorter!',
    rewardRange: [150, 240],
  },
  {
    category: 'Logic',
    difficulty: 'Medium',
    prompt: 'A clock reads 3:15. What is the exact angle (in degrees) between the hour and minute hands?',
    correct: '7.5°',
    distractors: ['0°', '15°', '22.5°'],
    explanation: 'At 3:15, the minute hand is at 90°, and the hour hand has moved a quarter of 30° past 3 (97.5°), difference = 7.5°.',
    rewardRange: [260, 400],
  },
  {
    category: 'Pattern',
    difficulty: 'Hard',
    prompt: 'If `1 = 3`, `2 = 3`, `3 = 5`, `4 = 4`, `5 = 4`, what does `6` equal?',
    correct: '3',
    distractors: ['6', '5', '4'],
    explanation: 'Each number maps to the number of letters in its English spelling ("six" has 3 letters).',
    rewardRange: [240, 380],
  },
  {
    category: 'Logic',
    difficulty: 'Medium',
    prompt: 'Lily pads double in area each day. If it takes 48 days to cover a full pond, on which day was the pond half covered?',
    correct: 'Day 47',
    distractors: ['Day 24', 'Day 36', 'Day 46'],
    explanation: 'Since it doubles daily, half coverage happens 1 day before full coverage: Day 47.',
    rewardRange: [190, 300],
  },
];

function generateSequencePuzzle() {
  const variant = randInt(1, 3);
  if (variant === 1) {
    // Increasing step: start, +d, +(d+step), +(d+2*step)...
    const start = randInt(2, 14);
    const d = randInt(2, 6);
    const step = randInt(2, 5);
    const a = start;
    const b = a + d;
    const c = b + d + step;
    const e = c + d + step * 2;
    const ans = e + d + step * 3;
    return {
      category: 'Pattern',
      difficulty: 'Medium',
      prompt: `Find the missing number in the sequence:\n**${a}, ${b}, ${c}, ${e}, ?**`,
      correct: String(ans),
      distractors: [String(ans + step), String(ans - step), String(ans + d)],
      explanation: `Differences grow by +${step} each step (+${d}, +${d + step}, +${d + step * 2}, +${d + step * 3}).`,
      rewardRange: [180, 310],
    };
  }
  if (variant === 2) {
    // Double + offset sequence: x2 + k
    const start = randInt(2, 7);
    const k = randInt(1, 4);
    const n1 = start;
    const n2 = n1 * 2 + k;
    const n3 = n2 * 2 + k;
    const n4 = n3 * 2 + k;
    const ans = n4 * 2 + k;
    return {
      category: 'Pattern',
      difficulty: 'Hard',
      prompt: `Crack the rule and find the next number:\n**${n1}, ${n2}, ${n3}, ${n4}, ?**`,
      correct: String(ans),
      distractors: [String(ans - k), String(ans + 2), String(n4 * 2)],
      explanation: `Each term is \`previous × 2 + ${k}\` (${n4} × 2 + ${k} = ${ans}).`,
      rewardRange: [230, 370],
    };
  }
  // Alternating squares + offset
  const base = randInt(2, 6);
  const offset = randInt(1, 5);
  const seq = [0, 1, 2, 3].map((i) => (base + i) * (base + i) + offset);
  const ans = (base + 4) * (base + 4) + offset;
  return {
    category: 'Pattern',
    difficulty: 'Hard',
    prompt: `Find the next number in this pattern:\n**${seq.join(', ')}, ?**`,
    correct: String(ans),
    distractors: [String(ans - 2), String(ans + 4), String((base + 4) * (base + 4))],
    explanation: `Pattern is \`n² + ${offset}\` starting from \`n = ${base}\` (${base + 4}² + ${offset} = ${ans}).`,
    rewardRange: [240, 390],
  };
}

function generateMathEquationPuzzle() {
  const a = randInt(4, 15);
  const b = randInt(3, 12);
  const c = randInt(2, 9);
  const result1 = a * 2 + b;
  const result2 = a + b + c;
  return {
    category: 'Math Logic',
    difficulty: 'Medium',
    prompt: [
      'Solve the symbol puzzle:',
      `🔺 + 🔺 + 🔹 = **${result1}**`,
      `🔺 + 🔹 + ⭐ = **${result2}**`,
      `🔺 = **${a}**`,
      '',
      'What is the value of **⭐ × 🔹**?',
    ].join('\n'),
    correct: String(c * b),
    distractors: [String(c * b + a), String((c + 1) * b), String(c + b)],
    explanation: `🔺 = ${a}, 🔹 = ${b}, ⭐ = ${c}, so ⭐ × 🔹 = ${c * b}.`,
    rewardRange: [200, 340],
  };
}

function generateCipherPuzzle() {
  const words = ['ANGEL', 'CIPHER', 'GALAXY', 'VAULT', 'MATRIX', 'PRISM', 'QUEST', 'SPARK'];
  const word = words[randInt(0, words.length - 1)];
  const shift = randInt(2, 5);
  const encode = (str, s) =>
    str
      .split('')
      .map((ch) => String.fromCharCode(((ch.charCodeAt(0) - 65 + s) % 26) + 65))
      .join('');

  const encoded = encode(word, shift);
  const wrongPool = words.filter((w) => w !== word);
  const pickedWrongs = [];
  while (pickedWrongs.length < 3 && wrongPool.length > 0) {
    const idx = randInt(0, wrongPool.length - 1);
    pickedWrongs.push(wrongPool.splice(idx, 1)[0]);
  }
  return {
    category: 'Cipher',
    difficulty: 'Hard',
    prompt: `Every letter below was shifted forward by **+${shift}** in the alphabet.\nDecode: **\`${encoded}\`**`,
    correct: word,
    distractors: pickedWrongs,
    explanation: `Shifting each letter back by ${shift} reveals **${word}**.`,
    rewardRange: [220, 390],
  };
}

export function generatePuzzleQuestion() {
  const roll = Math.random();
  let raw;
  if (roll < 0.45) {
    raw = CURATED_PUZZLES[randInt(0, CURATED_PUZZLES.length - 1)];
  } else if (roll < 0.68) {
    raw = generateSequencePuzzle();
  } else if (roll < 0.85) {
    raw = generateMathEquationPuzzle();
  } else {
    raw = generateCipherPuzzle();
  }

  const { choices, correctIndex } = shuffleWithCorrect(
    [raw.correct, ...(raw.distractors || [])],
    raw.correct,
  );
  const [minR, maxR] = raw.rewardRange || [150, 400];
  const rewardCoins = randInt(Math.max(150, minR), Math.min(400, maxR));

  return {
    category: raw.category,
    difficulty: raw.difficulty,
    prompt: raw.prompt,
    choices,
    correctIndex,
    explanation: raw.explanation,
    rewardCoins,
  };
}
