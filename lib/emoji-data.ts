/*
 * Compact emoji set for the self-built picker (system emoji font, no sprites).
 * Format: "emoji keywords|emoji keywords|…". A leading "~" marks emoji that take skin tones.
 * Loaded lazily with the picker, so it never weighs on the main bundle.
 */

export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  data: string;
}

export const CATEGORIES: EmojiCategory[] = [
  {
    id: "smileys",
    label: "Smileys",
    icon: "😀",
    data: "😀 grinning smile happy|😃 smiley happy|😄 smile happy|😁 grin beaming|😆 laughing|😅 sweat smile|🤣 rofl rolling laughing|😂 joy tears laughing|🙂 slightly smiling|🙃 upside down|😉 wink|😊 blush smiling|😇 innocent halo|🥰 smiling hearts love|😍 heart eyes love|🤩 star struck|😘 kiss blowing|😗 kissing|😚 kissing closed eyes|😙 kissing smiling|😋 yum tasty|😛 tongue|😜 winking tongue|🤪 zany crazy|😝 squinting tongue|🤑 money mouth|🤗 hug hugging|🤭 hand over mouth oops|🤫 shush quiet|🤔 thinking hmm|🤐 zipper mouth|🤨 raised eyebrow|😐 neutral|😑 expressionless|😶 no mouth|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace|🤥 lying|😌 relieved|😔 pensive|😪 sleepy|🤤 drooling|😴 sleeping|😷 mask sick|🤒 thermometer sick|🤕 bandage hurt|🤢 nauseated|🤮 vomiting|🤧 sneezing|🥵 hot|🥶 cold|🥴 woozy|😵 dizzy|🤯 mind blown exploding|🤠 cowboy|🥳 party celebrate|😎 cool sunglasses|🤓 nerd|🧐 monocle|😕 confused|😟 worried|🙁 frowning|☹️ frown sad|😮 open mouth wow|😯 hushed|😲 astonished|😳 flushed|🥺 pleading puppy|😦 frowning open|😧 anguished|😨 fearful|😰 anxious sweat|😥 sad relieved|😢 cry tear|😭 sob crying|😱 scream fear|😖 confounded|😣 persevering|😞 disappointed|😓 downcast sweat|😩 weary|😫 tired|🥱 yawn bored|😤 triumph huff|😡 pout angry|😠 angry|🤬 cursing swearing|😈 smiling devil|👿 imp devil|💀 skull dead|💩 poop|🤡 clown|👻 ghost|👽 alien|🤖 robot|😺 cat smile|😸 cat grin|😹 cat joy|😻 cat heart eyes|🙈 see no evil monkey|🙉 hear no evil|🙊 speak no evil",
  },
  {
    id: "people",
    label: "People",
    icon: "👋",
    data: "~👋 wave hello bye|~🤚 raised back hand|~✋ raised hand stop|~🖖 vulcan|~👌 ok perfect|~🤌 pinched fingers|~🤏 pinching small|~✌️ victory peace|~🤞 fingers crossed luck|~🤟 love you|~🤘 rock horns|~🤙 call me|~👈 point left|~👉 point right|~👆 point up|~👇 point down|~☝️ index up|~👍 thumbs up yes like|~👎 thumbs down no|~✊ fist raised|~👊 punch fist bump|~🤛 left fist|~🤜 right fist|~👏 clap applause|~🙌 raising hands hooray|~👐 open hands|~🤲 palms up|~🙏 pray thanks please|~✍️ writing|~💅 nail polish|~💪 muscle strong flex|🧠 brain smart|👀 eyes look|👁️ eye|👅 tongue|👄 mouth lips|~👶 baby|~🧒 child|~👦 boy|~👧 girl|~🧑 person|~👨 man|~👩 woman|~🧓 older person|~👴 old man|~👵 old woman|~🙋 raising hand|~🙇 bowing|~🤦 facepalm|~🤷 shrug|~🧑‍💻 technologist developer coder|~👨‍💻 man developer|~👩‍💻 woman developer|~🧑‍🎨 artist designer|~🧑‍🏫 teacher|~🧑‍💼 office worker|~🧑‍🔧 mechanic|~🧑‍🍳 cook chef|~🏃 running|~🚶 walking|~💃 dancing|~🕺 man dancing|👯 party people|🤝 handshake deal|💑 couple|👪 family|🗣️ speaking|👥 people busts",
  },
  {
    id: "nature",
    label: "Animals & nature",
    icon: "🐶",
    data: "🐶 dog puppy|🐱 cat kitten|🐭 mouse|🐹 hamster|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🐔 chicken|🐧 penguin|🐦 bird|🐤 chick|🦆 duck|🦅 eagle|🦉 owl|🐺 wolf|🐴 horse|🦄 unicorn|🐝 bee|🐛 bug|🦋 butterfly|🐌 snail|🐞 ladybug|🐢 turtle|🐍 snake|🐙 octopus|🐬 dolphin|🐳 whale|🐟 fish|🦈 shark|🐘 elephant|🦒 giraffe|🐪 camel|🌵 cactus|🎄 christmas tree|🌲 evergreen tree|🌳 tree|🌴 palm tree|🌱 seedling|🌿 herb|🍀 four leaf clover luck|🍁 maple leaf|🍂 fallen leaves|🌷 tulip|🌹 rose|🌺 hibiscus|🌸 cherry blossom|🌼 blossom|🌻 sunflower|🌞 sun face|🌝 full moon face|🌙 crescent moon|⭐ star|🌟 glowing star|✨ sparkles|⚡ lightning zap|🔥 fire hot lit|🌈 rainbow|☀️ sun sunny|⛅ partly cloudy|☁️ cloud|🌧️ rain|⛈️ storm|❄️ snowflake cold|☃️ snowman|💧 droplet|🌊 wave ocean",
  },
  {
    id: "food",
    label: "Food & drink",
    icon: "🍕",
    data: "🍏 green apple|🍎 apple|🍐 pear|🍊 orange|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🫐 blueberries|🍒 cherries|🍑 peach|🥭 mango|🍍 pineapple|🥥 coconut|🥝 kiwi|🍅 tomato|🥑 avocado|🍆 eggplant|🥔 potato|🥕 carrot|🌽 corn|🌶️ hot pepper chilli|🥒 cucumber|🥦 broccoli|🧄 garlic|🧅 onion|🍞 bread|🥐 croissant|🥯 bagel|🧀 cheese|🥚 egg|🍳 cooking fried egg|🥞 pancakes|🥓 bacon|🍗 chicken leg|🍔 burger|🍟 fries|🍕 pizza|🌭 hot dog|🥪 sandwich|🌮 taco|🌯 burrito|🥗 salad|🍝 spaghetti pasta|🍜 ramen noodles|🍛 curry rice|🍣 sushi|🍱 bento|🥟 dumpling|🍤 shrimp|🍚 rice|🍦 ice cream|🍩 doughnut donut|🍪 cookie|🎂 birthday cake|🍰 cake slice|🧁 cupcake|🍫 chocolate|🍬 candy|🍭 lollipop|🍿 popcorn|☕ coffee tea hot|🍵 tea|🧋 bubble tea|🥤 soft drink|🧃 juice box|🍺 beer|🍻 cheers beers|🥂 champagne cheers|🍷 wine|🥃 whisky|🍹 tropical drink|🍾 bottle popping|🥛 milk|💧 water",
  },
  {
    id: "activity",
    label: "Activities",
    icon: "⚽",
    data: "⚽ soccer football|🏀 basketball|🏈 american football|⚾ baseball|🎾 tennis|🏐 volleyball|🏉 rugby|🎱 pool 8 ball|🏓 ping pong|🏸 badminton|🏏 cricket|🥅 goal|⛳ golf|🏹 archery|🎣 fishing|🥊 boxing|🥋 martial arts|⛸️ ice skate|🎿 ski|🏂 snowboard|~🏋️ weight lifting gym|~🚴 cycling|~🏊 swimming|~🧘 yoga|🏆 trophy win|🥇 gold medal first|🥈 silver medal|🥉 bronze medal|🏅 medal|🎖️ military medal|🎗️ ribbon|🎫 ticket|🎪 circus|🎭 theatre|🎨 art palette|🎬 clapper movie|🎤 microphone sing|🎧 headphones music|🎼 score music|🎹 piano|🥁 drum|🎷 saxophone|🎺 trumpet|🎸 guitar|🎻 violin|🎲 dice game|♟️ chess|🎯 target bullseye|🎳 bowling|🎮 video game controller|🧩 puzzle|🎉 party popper tada celebrate|🎊 confetti|🎈 balloon|🎁 gift present|🎀 ribbon bow|🪅 pinata",
  },
  {
    id: "travel",
    label: "Travel & places",
    icon: "✈️",
    data: "🚗 car|🚕 taxi|🚙 suv|🚌 bus|🚎 trolleybus|🏎️ race car|🚓 police car|🚑 ambulance|🚒 fire engine|🚐 minibus|🚚 truck delivery|🛵 scooter|🏍️ motorcycle|🚲 bicycle bike|🛴 kick scooter|🚨 siren|🚦 traffic light|🛑 stop sign|🚧 construction|⚓ anchor|⛵ sailboat|🚤 speedboat|🚢 ship|✈️ airplane flight|🛫 departure|🛬 arrival|🚁 helicopter|🚀 rocket launch ship it|🛸 ufo|🚉 station|🚆 train|🚇 metro|🗺️ map|🧭 compass|🏔️ mountain snow|⛰️ mountain|🏕️ camping|🏖️ beach|🏝️ island|🏜️ desert|🏠 house home|🏡 home garden|🏢 office building|🏬 department store|🏭 factory|🏥 hospital|🏦 bank|🏨 hotel|🏪 store|🏫 school|⛪ church|🕌 mosque|🛕 temple|🗼 tower|🗽 statue of liberty|🌉 bridge|🌃 night city|🌆 cityscape dusk|🌅 sunrise|🌄 sunrise mountains|🎡 ferris wheel|🎢 roller coaster|⛲ fountain|🌍 earth globe world|⏰ alarm clock|⏳ hourglass|⌛ hourglass done|⌚ watch|🕐 one oclock|📅 calendar date|🗓️ spiral calendar",
  },
  {
    id: "objects",
    label: "Objects",
    icon: "💡",
    data: "💡 bulb idea|🔦 flashlight|🕯️ candle|📱 phone mobile|💻 laptop computer|🖥️ desktop computer|⌨️ keyboard|🖱️ mouse computer|🖨️ printer|💾 floppy save|💿 cd|📷 camera photo|📸 camera flash|🎥 movie camera|📹 video camera|📺 tv|📻 radio|🎙️ studio microphone|☎️ telephone|📞 receiver call|📟 pager|🔋 battery|🔌 plug|💸 money flying|💵 dollar|💰 money bag|💳 credit card|🧾 receipt|💎 gem diamond|⚖️ scales|🔧 wrench|🔨 hammer|🛠️ tools|⚙️ gear settings|🔩 nut bolt|🧰 toolbox|🧲 magnet|🔬 microscope|🔭 telescope|💉 syringe|💊 pill|🩺 stethoscope|🚪 door|🛋️ couch|🪑 chair|🚽 toilet|🛁 bathtub|🧹 broom|🧺 basket|🧻 toilet paper|🧼 soap|🔑 key|🗝️ old key|🔒 locked|🔓 unlocked|🛡️ shield|✏️ pencil|✒️ pen nib|🖊️ pen|🖌️ paintbrush|🖍️ crayon|📝 memo note|📁 folder|📂 open folder|📄 page document|📃 page curl|📑 bookmark tabs|📊 bar chart|📈 chart up growth|📉 chart down|📋 clipboard|📌 pin|📍 location pin|📎 paperclip|🖇️ linked paperclips|📏 ruler|📐 triangle ruler|✂️ scissors|🗂️ dividers|🗃️ card file box|🗄️ cabinet|🗑️ trash bin|📦 package box|📫 mailbox|📮 postbox|✉️ envelope mail|📧 email|📨 incoming envelope|📩 envelope arrow|📤 outbox|📥 inbox|📚 books|📖 open book|🔖 bookmark|🏷️ label tag|🔍 search magnifier|🔎 magnifier right|🔗 link|📣 megaphone|📢 loudspeaker announce|🔔 bell notification|🔕 no bell mute|🎵 music note|⏱️ stopwatch|⏲️ timer",
  },
  {
    id: "symbols",
    label: "Symbols",
    icon: "❤️",
    data: "❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid|💝 heart ribbon|💯 hundred perfect|💢 anger|💥 boom collision|💫 dizzy star|💦 sweat drops|💨 dash|💬 speech bubble|💭 thought bubble|🗯️ anger bubble|💤 zzz sleep|✅ check done yes|☑️ ballot check|✔️ check mark|❌ cross no wrong|❎ cross button|➕ plus|➖ minus|➗ divide|✖️ multiply|❓ question|❔ white question|❗ exclamation|❕ white exclamation|‼️ double exclamation|⁉️ interrobang|⚠️ warning|🚫 prohibited no|⛔ no entry|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle|🟥 red square|🟩 green square|🟦 blue square|⬛ black square|⬜ white square|🔶 orange diamond|🔷 blue diamond|🔺 red triangle up|🔻 red triangle down|▶️ play|⏸️ pause|⏹️ stop|⏺️ record|⏭️ next|⏮️ previous|🔁 repeat|🔄 refresh arrows|⬆️ up arrow|⬇️ down arrow|⬅️ left arrow|➡️ right arrow|↩️ return|↪️ forward|🔝 top|🆕 new|🆗 ok button|🆒 cool button|🆓 free|🆙 up button|🔜 soon|♻️ recycle|✳️ asterisk|❇️ sparkle|©️ copyright|®️ registered|™️ trademark|#️⃣ hash|*️⃣ asterisk key|0️⃣ zero|1️⃣ one|2️⃣ two|3️⃣ three|🔟 ten|ℹ️ information|🅰️ a button|🅱️ b button|🆎 ab|🆘 sos help|♾️ infinity",
  },
  {
    id: "flags",
    label: "Flags",
    icon: "🏳️",
    data: "🏁 chequered flag finish|🚩 red flag|🎌 crossed flags|🏴 black flag|🏳️ white flag|🏳️‍🌈 rainbow flag pride|🇮🇳 india|🇺🇸 united states usa|🇬🇧 united kingdom uk|🇨🇦 canada|🇦🇺 australia|🇩🇪 germany|🇫🇷 france|🇪🇸 spain|🇮🇹 italy|🇳🇱 netherlands|🇸🇪 sweden|🇨🇭 switzerland|🇯🇵 japan|🇰🇷 south korea|🇨🇳 china|🇸🇬 singapore|🇦🇪 united arab emirates uae|🇸🇦 saudi arabia|🇧🇷 brazil|🇲🇽 mexico|🇿🇦 south africa|🇳🇬 nigeria|🇰🇪 kenya|🇪🇬 egypt|🇧🇩 bangladesh|🇵🇰 pakistan|🇱🇰 sri lanka|🇳🇵 nepal|🇮🇩 indonesia|🇲🇾 malaysia|🇹🇭 thailand|🇵🇭 philippines|🇻🇳 vietnam|🇳🇿 new zealand|🇮🇪 ireland|🇵🇹 portugal|🇷🇺 russia|🇺🇦 ukraine|🇹🇷 turkey|🇮🇱 israel|🇦🇷 argentina|🇪🇺 european union",
  },
];

export interface Emoji {
  e: string;
  words: string;
  tone: boolean;
}

let parsed: { id: string; label: string; icon: string; emojis: Emoji[] }[] | null = null;

export function emojiCategories() {
  if (!parsed) {
    parsed = CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      icon: c.icon,
      emojis: c.data.split("|").map((entry) => {
        const tone = entry.startsWith("~");
        const s = tone ? entry.slice(1) : entry;
        const sp = s.indexOf(" ");
        return { e: s.slice(0, sp), words: s.slice(sp + 1), tone };
      }),
    }));
  }
  return parsed;
}

/** Skin tone modifiers (Fitzpatrick 1-2 … 6). "" = default yellow. */
export const TONES = ["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"];

/** Puts the tone after the first code point (dropping a variation selector there). */
export function withTone(e: string, tone: string) {
  if (!tone) return e;
  const chars = [...e];
  const rest = chars.slice(1);
  if (rest[0] === "️") rest.shift();
  return chars[0] + tone + rest.join("");
}
