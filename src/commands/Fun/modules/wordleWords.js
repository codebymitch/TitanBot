export const WORDLE_WORDS = Object.freeze([
  'ABOUT', 'ABOVE', 'ACTOR', 'ACUTE', 'ADMIT', 'ADOPT', 'ADULT', 'AFTER', 'AGAIN', 'AGENT',
  'AGREE', 'AHEAD', 'ALARM', 'ALBUM', 'ALERT', 'ALIEN', 'ALIGN', 'ALIKE', 'ALIVE', 'ALLOW',
  'ALONE', 'ALONG', 'ALTER', 'AMBER', 'AMONG', 'ANGEL', 'ANGER', 'ANGLE', 'ANGRY', 'APART',
  'APPLE', 'APPLY', 'ARENA', 'ARGUE', 'ARISE', 'ARROW', 'ASSET', 'AUDIO', 'AUDIT', 'AVOID',
  'AWARD', 'AWARE', 'BADGE', 'BAKER', 'BASIC', 'BEACH', 'BEAST', 'BEGIN', 'BEING', 'BENCH',
  'BERRY', 'BIRTH', 'BLACK', 'BLADE', 'BLAME', 'BLANK', 'BLAST', 'BLAZE', 'BLEND', 'BLESS',
  'BLIND', 'BLOCK', 'BLOOM', 'BLOWN', 'BOARD', 'BOOST', 'BOUND', 'BRAIN', 'BRAND', 'BRAVE',
  'BREAD', 'BREAK', 'BREED', 'BRICK', 'BRIDE', 'BRIEF', 'BRING', 'BROAD', 'BROWN', 'BRUSH',
  'BUILD', 'BUILT', 'BUYER', 'CABIN', 'CABLE', 'CANDY', 'CARRY', 'CATCH', 'CAUSE', 'CHAIN',
  'CHAIR', 'CHALK', 'CHARM', 'CHART', 'CHASE', 'CHEAP', 'CHECK', 'CHEST', 'CHIEF', 'CHILD',
  'CHILL', 'CHINA', 'CHOSE', 'CIVIL', 'CLAIM', 'CLASS', 'CLEAN', 'CLEAR', 'CLIMB', 'CLOCK',
  'CLOSE', 'CLOTH', 'CLOUD', 'COACH', 'COAST', 'CORAL', 'COUCH', 'COULD', 'COUNT', 'COURT',
  'COVER', 'CRACK', 'CRAFT', 'CRANE', 'CRASH', 'CRAZY', 'CREAM', 'CREEK', 'CRISP', 'CROSS',
  'CROWD', 'CROWN', 'CRUSH', 'CURVE', 'CYCLE', 'DAILY', 'DANCE', 'DATED', 'DEALT', 'DEATH',
  'DEBUT', 'DELAY', 'DELTA', 'DENSE', 'DEPTH', 'DOUBT', 'DOZEN', 'DRAFT', 'DRAMA', 'DRANK',
  'DREAM', 'DRESS', 'DRIFT', 'DRINK', 'DRIVE', 'DROVE', 'EAGER', 'EAGLE', 'EARLY', 'EARTH',
  'EIGHT', 'ELITE', 'EMPTY', 'ENEMY', 'ENJOY', 'ENTER', 'ENTRY', 'EQUAL', 'ERROR', 'EVENT',
  'EVERY', 'EXACT', 'EXIST', 'EXTRA', 'FAINT', 'FAITH', 'FALSE', 'FANCY', 'FAULT', 'FAVOR',
  'FEAST', 'FIBER', 'FIELD', 'FIFTH', 'FIFTY', 'FIGHT', 'FINAL', 'FIRST', 'FIXED', 'FLAME',
  'FLASH', 'FLEET', 'FLESH', 'FLOAT', 'FLOOD', 'FLOOR', 'FLOUR', 'FLUID', 'FOCUS', 'FORCE',
  'FORGE', 'FORTH', 'FOUND', 'FRAME', 'FRANK', 'FRESH', 'FRONT', 'FROST', 'FRUIT', 'FULLY',
  'FUNNY', 'GHOST', 'GIANT', 'GIVEN', 'GLASS', 'GLOBE', 'GLORY', 'GLOVE', 'GRACE', 'GRADE',
  'GRAIN', 'GRAND', 'GRANT', 'GRAPE', 'GRAPH', 'GRASP', 'GRASS', 'GRAVE', 'GREAT', 'GREEN',
  'GREET', 'GRIEF', 'GRILL', 'GRIND', 'GROSS', 'GROUP', 'GROWN', 'GUARD', 'GUESS', 'GUEST',
  'GUIDE', 'GUILT', 'HABIT', 'HAPPY', 'HARSH', 'HEART', 'HEAVY', 'HEDGE', 'HELLO', 'HENCE',
  'HONEY', 'HONOR', 'HORSE', 'HOTEL', 'HOUSE', 'HUMAN', 'HUMOR', 'IDEAL', 'IMAGE', 'INDEX',
  'INNER', 'INPUT', 'ISSUE', 'IVORY', 'JELLY', 'JEWEL', 'JOINT', 'JUDGE', 'JUICE', 'KNIFE',
  'KNOCK', 'KNOWN', 'LABEL', 'LARGE', 'LASER', 'LATER', 'LAUGH', 'LAYER', 'LEARN', 'LEASE',
  'LEAST', 'LEAVE', 'LEGAL', 'LEMON', 'LEVEL', 'LIGHT', 'LIMIT', 'LINKS', 'LOCAL', 'LOGIC',
  'LOOSE', 'LOVER', 'LOWER', 'LUCKY', 'LUNCH', 'MAGIC', 'MAJOR', 'MAKER', 'MAPLE', 'MARCH',
  'MATCH', 'MAYOR', 'MEDIA', 'MERCY', 'METAL', 'METER', 'MIGHT', 'MINOR', 'MINUS', 'MIXED',
  'MODEL', 'MONEY', 'MONTH', 'MORAL', 'MOTOR', 'MOUNT', 'MOUSE', 'MOUTH', 'MOVIE', 'MUSIC',
  'NERVE', 'NEVER', 'NEWLY', 'NIGHT', 'NOISE', 'NORTH', 'NOVEL', 'NURSE', 'OCCUR', 'OCEAN',
  'OFFER', 'OFTEN', 'OLIVE', 'ONION', 'OPERA', 'ORBIT', 'ORDER', 'OTHER', 'OUGHT', 'OUTER',
  'OWNER', 'PAINT', 'PANEL', 'PAPER', 'PARTY', 'PATCH', 'PAUSE', 'PEACE', 'PEARL', 'PENNY',
  'PHASE', 'PHONE', 'PHOTO', 'PIANO', 'PIECE', 'PILOT', 'PITCH', 'PIXEL', 'PIZZA', 'PLACE',
  'PLAIN', 'PLANE', 'PLANT', 'PLATE', 'PLAZA', 'POINT', 'POUND', 'POWER', 'PRESS', 'PRICE',
  'PRIDE', 'PRIME', 'PRINT', 'PRIOR', 'PRIZE', 'PROOF', 'PROUD', 'PROVE', 'PULSE', 'PUNCH',
  'QUEEN', 'QUEST', 'QUICK', 'QUIET', 'QUITE', 'QUOTE', 'RADIO', 'RAISE', 'RANGE', 'RAPID',
  'RATIO', 'REACH', 'REACT', 'READY', 'REALM', 'REBEL', 'REFER', 'RELAX', 'REPLY', 'RIDER',
  'RIDGE', 'RIGHT', 'RIGID', 'RIVER', 'ROAST', 'ROBOT', 'ROCKY', 'ROMAN', 'ROUGH', 'ROUND',
  'ROUTE', 'ROYAL', 'RURAL', 'SCALE', 'SCENE', 'SCOPE', 'SCORE', 'SCOUT', 'SENSE', 'SERVE',
  'SEVEN', 'SHADE', 'SHAKE', 'SHALL', 'SHAME', 'SHAPE', 'SHARE', 'SHARK', 'SHARP', 'SHEEP',
  'SHEET', 'SHELF', 'SHELL', 'SHIFT', 'SHINE', 'SHIRT', 'SHOCK', 'SHOOT', 'SHORT', 'SHOUT',
  'SHOWN', 'SIGHT', 'SINCE', 'SIXTH', 'SIXTY', 'SKILL', 'SLEEP', 'SLICE', 'SLIDE', 'SMALL',
  'SMART', 'SMILE', 'SMOKE', 'SNAKE', 'SOLAR', 'SOLID', 'SOLVE', 'SORRY', 'SOUND', 'SOUTH',
  'SPACE', 'SPARE', 'SPARK', 'SPEAK', 'SPEED', 'SPEND', 'SPICE', 'SPINE', 'SPLIT', 'SPOKE',
  'SPORT', 'SQUAD', 'STACK', 'STAFF', 'STAGE', 'STAIN', 'STAKE', 'STAMP', 'STAND', 'STARE',
  'START', 'STATE', 'STEAM', 'STEEL', 'STEEP', 'STEER', 'STICK', 'STILL', 'STOCK', 'STONE',
  'STOOD', 'STORE', 'STORM', 'STORY', 'STRAP', 'STRAW', 'STRIP', 'STUCK', 'STUDY', 'STUFF',
  'STYLE', 'SUGAR', 'SUITE', 'SUNNY', 'SUPER', 'SWEET', 'SWING', 'SWORD', 'TABLE', 'TASTE',
  'TEACH', 'TEETH', 'THANK', 'THEFT', 'THEIR', 'THEME', 'THERE', 'THESE', 'THICK', 'THING',
  'THINK', 'THIRD', 'THOSE', 'THREE', 'THREW', 'THROW', 'TIGER', 'TIGHT', 'TIRED', 'TITLE',
  'TODAY', 'TOKEN', 'TOPIC', 'TOTAL', 'TOUCH', 'TOUGH', 'TOWER', 'TRACK', 'TRADE', 'TRAIL',
  'TRAIN', 'TRAIT', 'TRASH', 'TREAT', 'TREND', 'TRIAL', 'TRIBE', 'TRICK', 'TRIED', 'TROOP',
  'TRUCK', 'TRULY', 'TRUMP', 'TRUST', 'TRUTH', 'TWICE', 'TWIST', 'UNCLE', 'UNDER', 'UNION',
  'UNITY', 'UNTIL', 'UPPER', 'UPSET', 'URBAN', 'USAGE', 'USUAL', 'VALID', 'VALUE', 'VALVE',
  'VAULT', 'VIDEO', 'VIRUS', 'VISIT', 'VITAL', 'VIVID', 'VOCAL', 'VOICE', 'VOTER', 'WASTE',
  'WATCH', 'WATER', 'WEAVE', 'WHALE', 'WHEAT', 'WHEEL', 'WHERE', 'WHICH', 'WHILE', 'WHITE',
  'WHOLE', 'WHOSE', 'WIDTH', 'WOMAN', 'WORLD', 'WORRY', 'WORSE', 'WORST', 'WORTH', 'WOULD',
  'WOUND', 'WRIST', 'WRITE', 'WRONG', 'WROTE', 'YIELD', 'YOUNG', 'YOUTH', 'ZEBRA',
]);

/**
 * Evaluate a 5-letter uppercase guess against a 5-letter uppercase target word
 * using standard Wordle duplicate-letter handling.
 */
export function evaluateWordleGuess(guess, target) {
  const result = Array(5).fill('⬛');
  const remaining = new Map();

  for (let i = 0; i < 5; i++) {
    if (guess[i] === target[i]) {
      result[i] = '🟩';
    } else {
      remaining.set(target[i], (remaining.get(target[i]) || 0) + 1);
    }
  }

  for (let i = 0; i < 5; i++) {
    if (result[i] === '🟩') continue;
    const count = remaining.get(guess[i]) || 0;
    if (count > 0) {
      result[i] = '🟨';
      remaining.set(guess[i], count - 1);
    }
  }

  return result.join('');
}
