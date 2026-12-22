/**
 * The Atlas (/atlas): what everything out there is, in plain language. Hand-written; round figures, chosen to hold.
 * In `text`, [[slug]] or [[slug|words]] links to another entry. `match` is a pattern on MAST's target classes and
 * ties an entry to Webb's archive (observation count, pictures built here).
 */
export type AtlasEntry = {
  slug: string;
  name: string;
  /** one sentence: the answer to "what is it?" */
  is: string;
  text: string[];
  facts: [string, string][];
  /** ESA/Webb picture ids, the first one leads; or a file of this site with its credit */
  pictures?: string[];
  local?: { src: string; alt: string; credit: string };
  match?: string;
  /** where on this site to see more */
  go?: { href: string; label: string };
};
export type AtlasChapter = { id: string; title: string; intro: string; entries: AtlasEntry[] };

export const ATLAS: AtlasChapter[] = [
  {
    id: "neighbourhood",
    title: "Our neighbourhood",
    intro: "One star and everything that falls around it.",
    entries: [
      {
        slug: "sun", name: "The Sun", is: "The star we live next to: a ball of hot gas that shines by turning hydrogen into helium.",
        text: [
          "The Sun holds more than 99.8% of all the mass in the Solar System. Its own weight squeezes the centre to about 15 million degrees, hot enough for hydrogen nuclei to fuse into helium. Every second it turns some four million tonnes of matter into light.",
          "It is an ordinary [[star]], about halfway through its life. In around five billion years it will swell into a [[red-giant]], then leave a [[white-dwarf]] behind.",
        ],
        facts: [["Age", "4.6 billion years"], ["Width", "1.39 million km, 109 Earths"], ["Its light reaches us in", "8 min 20 s"]],
        local: { src: "/scale/sun-171.webp", alt: "The Sun in extreme ultraviolet light, with bright loops of hot gas", credit: "NASA/SDO, AIA 171 Å" },
        go: { href: "/scale", label: "Travel outward from the Earth" },
      },
      {
        slug: "planet", name: "Planets", is: "Large round bodies that circle a star and have cleared their path of other debris.",
        text: [
          "The Sun has eight. The four near it are small and rocky; the four farther out are giants, two made mostly of hydrogen and helium (Jupiter and Saturn) and two rich in water, ammonia and methane (Uranus and Neptune).",
          "Planets shine by reflected starlight, but they are also warm, so they glow in [[infrared]]. That is how Webb sees Jupiter's auroras and the faint rings of Uranus. Planets of other stars are called [[exoplanet|exoplanets]].",
        ],
        facts: [["In the Solar System", "8"], ["Largest", "Jupiter, 318 times Earth's mass"], ["Farthest from the Sun", "Neptune, 30 times Earth's distance"]],
        pictures: ["jupiter-auroras1", "weic2332a", "saturn1", "weic2214c"], match: "^solar system.*planet",
      },
      {
        slug: "moon", name: "Moons", is: "Natural satellites: worlds that circle a planet instead of a star.",
        text: [
          "Ours is unusually large next to its planet, and probably formed from the debris of a giant impact on the young Earth. Saturn has more than 270 known moons, most of them only a few kilometres wide.",
          "Some of the best places to look for life nearby are moons. Europa hides a salty ocean under its ice, and Titan has a thick atmosphere with clouds, rain and lakes of liquid methane.",
        ],
        facts: [["Distance of our Moon", "384,400 km on average"], ["Largest", "Ganymede (Jupiter), wider than Mercury"], ["With a thick atmosphere", "Only Titan"]],
        pictures: ["weic2323a", "titan2"], match: "^solar system.*(satellite|moon)",
      },
      {
        slug: "asteroid", name: "Asteroids", is: "Rocky and metallic leftovers from the time the planets formed.",
        text: [
          "Most of them circle between Mars and Jupiter. Films show them crowded together, but the main belt is almost empty: spacecraft cross it without steering around anything. All of them together weigh only a few percent of our [[moon|Moon]].",
          "Some cross the Earth's path. One about 10 km wide struck Mexico 66 million years ago and ended the age of the dinosaurs. Because they barely changed since, asteroids are samples of the early Solar System.",
        ],
        facts: [["Known", "More than a million"], ["Largest", "Ceres, 940 km, also a dwarf planet"], ["Age", "About 4.6 billion years"]],
        match: "asteroid",
      },
      {
        slug: "comet", name: "Comets", is: "Lumps of ice and dust that grow a glowing cloud and tails when they come near the Sun.",
        text: [
          "The solid part is usually only a few kilometres across. Sunlight turns its ice straight into gas, which carries dust away. The tails always point roughly away from the [[sun]], so an outbound comet travels tail first.",
          "They come from two reservoirs: the Kuiper belt beyond Neptune, and the Oort cloud, a vast shell thought to reach a good part of the way to the next star. Webb found water vapour around comet Read, which lives in the [[asteroid]] belt, so ice survives there too.",
        ],
        facts: [["Solid core", "Usually 1 to 10 km"], ["Tails", "Up to millions of km long"], ["Halley returns", "In 2061"]],
        pictures: ["weic2313b"], match: "comet",
      },
      {
        slug: "dwarf-planet", name: "Dwarf planets", is: "Bodies round like a planet, but sharing their path with many others.",
        text: [
          "Five are officially recognised: Pluto, Eris, Haumea, Makemake and Ceres. All but Ceres live beyond Neptune, in the cold region called the Kuiper belt.",
          "Pluto was counted as the ninth [[planet]] until 2006. The discovery of Eris, almost the same size, forced astronomers to decide what the word means.",
        ],
        facts: [["Recognised", "5, with many candidates"], ["Pluto", "2,377 km wide"], ["Surface of Pluto", "About −230 °C"]],
        match: "dwarf-planet|kuiper|trans-neptunian",
      },
    ],
  },
  {
    id: "birth",
    title: "How stars are born",
    intro: "Cold gas collapses, and a few million years later there are stars with worlds around them.",
    entries: [
      {
        slug: "nebula", name: "Nebulae", is: "Clouds of gas and dust between the stars, and the places where new stars form.",
        text: [
          "Space between the stars is nearly empty, but not quite. Where gas gathers and stays cold, gravity pulls it into clumps, and the densest clumps become [[protostar|protostars]].",
          "Dust hides all of this in visible light. [[infrared|Infrared light]] passes through, so Webb sees the young stars inside. The bright edges in its pictures are walls of gas being carved by the light of hot new stars.",
        ],
        facts: [["Made of", "Mostly hydrogen, some helium, about 1% dust"], ["Coldest parts", "About −260 °C"], ["Nearest big one", "Orion, about 1,300 light-years"]],
        pictures: ["weic2205a", "weic2216b", "weic2212a", "weic2411a", "weic2316a"], match: "h ii region|molecular (gas|cloud)|emission nebula|interstellar",
      },
      {
        slug: "protostar", name: "Protostars", is: "Stars in the making, still wrapped in the cloud that feeds them.",
        text: [
          "A protostar shines because falling gas heats up, not because of fusion. Spinning gas settles into a [[planet-forming-disc|disc]], and some of it is thrown out along the poles in two narrow jets.",
          "Where a jet strikes the surrounding gas it glows. Those glowing knots are called Herbig-Haro objects.",
        ],
        facts: [["Lasts", "A few hundred thousand years"], ["Jets", "Often hundreds of km per second"], ["L1527, pictured", "About 100,000 years old"]],
        pictures: ["weic2219a", "weic2319a", "weic2322a", "weic2506a"], match: "protostar|herbig-haro",
      },
      {
        slug: "planet-forming-disc", name: "Planet-forming discs", is: "Flat, spinning rings of gas and dust around young stars, where planets grow.",
        text: [
          "Grains of dust stick together into pebbles, pebbles gather into bodies kilometres wide, and those collide to build [[planet|planets]]. Gaps in a disc can mark where a planet is already sweeping up material.",
          "The gas is gone within some millions of years, so giant planets have to form fast. Collisions between leftovers later make a thinner debris disc, like the one around the star Fomalhaut.",
        ],
        facts: [["Gas lasts", "Up to about 10 million years"], ["Typical width", "Several times Neptune's orbit"], ["Our own", "Became the Solar System"]],
        pictures: ["potm2501a", "potm2603b", "weic2312a", "potm2508a"], match: "protoplanetary|debris disk|circumstellar disk",
      },
      {
        slug: "star", name: "Stars", is: "Balls of gas heavy enough to fuse hydrogen in their cores, and shine for millions to trillions of years.",
        text: [
          "Mass decides almost everything about a star. Heavy ones are hot, blue and brilliant, and burn out in a few million years. Light ones are cool, red and dim, and last longer than the universe has existed.",
          "Gravity pulls in, heat pushes out, and the balance holds as long as there is fuel. Nearly every element heavier than helium, including the carbon and iron in you, was made by stars.",
        ],
        facts: [["In the Milky Way", "100 to 400 billion"], ["Lightest", "About 8% of the Sun's mass"], ["Surface", "About 2,000 to 50,000 °C"]],
        pictures: ["weic2316a", "weic2425a"], match: "^star; ?[obafgk] (dwarf|star)",
        go: { href: "/sky", label: "Find stars on the sky map" },
      },
      {
        slug: "red-dwarf", name: "Red dwarfs", is: "The smallest, coolest and most common stars.",
        text: [
          "About three of every four stars in our galaxy are red dwarfs, yet none can be seen with the naked eye. Our nearest neighbour, Proxima Centauri, is one.",
          "They use fuel so slowly that none has ever died of old age. Their small size also makes it easier to spot planets passing in front, so Webb spends much of its [[exoplanet]] time on them. TRAPPIST-1, with seven rocky planets, is the best known.",
        ],
        facts: [["Mass", "8% to about 60% of the Sun"], ["Lifetime", "Up to trillions of years"], ["Proxima Centauri", "4.2 light-years away"]],
        match: "m (dwarf|star)s",
        go: { href: "/worlds", label: "See worlds around red dwarfs" },
      },
      {
        slug: "brown-dwarf", name: "Brown dwarfs", is: "Objects between planets and stars: too light to keep hydrogen burning.",
        text: [
          "They form like [[star|stars]] but never get hot enough inside. They glow from leftover heat and fade over billions of years. The coldest known are cooler than a kitchen oven, and some are close to room temperature.",
          "Such cool objects shine almost only in [[infrared]], which makes Webb the best telescope ever built for them. In the young cluster IC 348 it found free-floating ones only a few times heavier than Jupiter.",
        ],
        facts: [["Mass", "About 13 to 80 Jupiters"], ["Width", "About the same as Jupiter"], ["First confirmed", "1995"]],
        pictures: ["weic2619a", "weic2331a"], match: "brown dwarf",
      },
      {
        slug: "star-cluster", name: "Star clusters", is: "Families of stars born together from the same cloud.",
        text: [
          "Young clusters like the Pleiades hold hundreds or thousands of [[star|stars]]. They drift apart over hundreds of millions of years. The Sun was probably born in one that has long since scattered.",
          "Since its members share the same age and distance, a cluster shows directly how stars of different mass evolve.",
        ],
        facts: [["Members", "Dozens to many thousands"], ["Pleiades", "About 440 light-years away"], ["Usually last", "Some hundred million years"]],
        pictures: ["weic2518a", "potm2409a", "weic2620a", "weic2407a"], match: "open (star )?cluster|young star cluster",
      },
      {
        slug: "globular-cluster", name: "Globular clusters", is: "Tight balls of hundreds of thousands of very old stars.",
        text: [
          "They orbit around [[galaxy|galaxies]] rather than inside the disc. Most formed over ten billion years ago, and their ages were an early test of how old the universe must be.",
          "Near the centre, stars are so crowded that a night sky there would hold thousands brighter than our brightest.",
        ],
        facts: [["Around the Milky Way", "More than 150"], ["Stars", "Tens of thousands to millions"], ["Age", "Mostly 10 to 13 billion years"]],
        pictures: ["potm2404a", "weic2611a"], match: "globular",
      },
    ],
  },
  {
    id: "endings",
    title: "How stars end",
    intro: "Light stars fade. Heavy ones explode. Both give back the matter new worlds are made of.",
    entries: [
      {
        slug: "red-giant", name: "Red giants", is: "Ageing stars that have run out of hydrogen in the core and swollen up.",
        text: [
          "When the core runs out of hydrogen it shrinks and heats, and the outer layers puff out and cool to orange or red. Aldebaran and Arcturus, easy to see at night, are giants of this kind.",
          "Late in this stage, stars lose their outer layers in slow winds full of dust. For stars like the [[sun]], the next step is a [[planetary-nebula]].",
        ],
        facts: [["Width", "Tens to hundreds of Suns"], ["The Sun's turn", "In about 5 billion years"], ["Then", "Mercury and Venus are swallowed, perhaps Earth"]],
        match: "giant star|agb star|asymptotic|red giant|giants",
      },
      {
        slug: "planetary-nebula", name: "Planetary nebulae", is: "Glowing shells of gas thrown off by a dying Sun-like star. They have nothing to do with planets.",
        text: [
          "The name comes from their round look in 18th-century telescopes. A star at the end of its [[red-giant]] stage sheds its outer layers, and the hot core left in the middle makes the gas glow.",
          "Many are not round at all. A companion star can twist the outflow into rings, lobes and spirals, and Webb shows these in fine detail.",
        ],
        facts: [["Lasts", "About 20,000 years"], ["Leaves behind", "A white dwarf"], ["Gives back", "Carbon, nitrogen and dust"]],
        pictures: ["weic2207b", "weic2320b", "weic2601a", "weic2514a", "potm2510a"], match: "planetary nebula",
      },
      {
        slug: "white-dwarf", name: "White dwarfs", is: "The bare, cooling core of a star like the Sun: a star's mass in the size of the Earth.",
        text: [
          "Nothing burns any more. What holds a white dwarf up is a quantum effect: electrons refuse to be packed any closer. A teaspoon of it would weigh several tonnes.",
          "There is a limit of about 1.4 Suns. Push a white dwarf to it with matter from a companion and it can explode as a type Ia [[supernova]]. Those all reach a similar brightness, so they serve to measure distances across the universe.",
        ],
        facts: [["Width", "About that of the Earth"], ["Typical mass", "0.6 Suns"], ["Future of", "More than 9 of 10 stars"]],
        pictures: ["weic2207c"], match: "white dwarf",
      },
      {
        slug: "wolf-rayet", name: "Wolf-Rayet stars", is: "Massive stars near their end, blowing their outer layers into space.",
        text: [
          "Their winds carry away as much matter as the Sun every hundred thousand years or so. Only the heaviest stars pass through this stage, and only briefly, so they are rare.",
          "Pairs of them make dust in regular pulses. Around Wolf-Rayet 140, Webb counted more than a dozen nested shells, one for each time the two stars swung close together.",
        ],
        facts: [["Surface", "30,000 to 200,000 °C"], ["WR 124, pictured", "Has shed about 10 Suns of gas"], ["Next", "Usually a supernova"]],
        pictures: ["weic2307a", "weic2501d", "wolf-rayet-apep"], match: "wolf-rayet",
      },
      {
        slug: "supernova", name: "Supernovae", is: "The explosion of a star, for weeks as bright as billions of Suns.",
        text: [
          "There are two main ways. A star more than about eight times the Sun's mass builds an iron core that cannot give energy; the core collapses in under a second and the rest is blown apart. Or a [[white-dwarf]] takes on too much matter and detonates.",
          "Supernovae spread oxygen, silicon and iron through space. What remains is a [[supernova-remnant]] and, after a collapse, a [[neutron-star]] or a [[black-hole]].",
        ],
        facts: [["In a galaxy like ours", "One or two per century"], ["Last seen by eye in the Milky Way", "1604"], ["Core collapse takes", "Less than a second"]],
        pictures: ["supernova-encore1"], match: "supernovae|supernova(?! remnant)",
      },
      {
        slug: "supernova-remnant", name: "Supernova remnants", is: "The expanding debris of an exploded star.",
        text: [
          "The wreck of the star races outward at thousands of kilometres per second and slams into the gas around it. It can be seen for tens of thousands of years before it blends into the galaxy.",
          "Cassiopeia A is one of the youngest in our galaxy. Its light reached us about 350 years ago, though no one is known for certain to have noticed the explosion.",
        ],
        facts: [["Cassiopeia A", "About 11,000 light-years away"], ["Crab Nebula", "Explosion recorded in 1054"], ["Speed", "Thousands of km per second"]],
        pictures: ["weic2330a", "weic2311a", "weic2326a"], match: "supernova remnant",
      },
      {
        slug: "neutron-star", name: "Neutron stars", is: "The crushed core of an exploded star: more than a Sun squeezed into the size of a city.",
        text: [
          "Collapse presses electrons and protons together into neutrons. A teaspoon of this matter would weigh billions of tonnes.",
          "Many spin fast and sweep beams of radio waves across space like a lighthouse. Seen from Earth they blink, and are called pulsars. The one inside the Crab Nebula turns 30 times a second.",
        ],
        facts: [["Width", "About 20 to 25 km"], ["Mass", "Usually about 1.4 Suns"], ["Fastest known", "716 turns per second"]],
        pictures: ["weic2417a"], match: "neutron star|pulsar|magnetar",
      },
      {
        slug: "kilonova", name: "Kilonovae", is: "The flash when two neutron stars collide, and a source of gold.",
        text: [
          "Two [[neutron-star|neutron stars]] in orbit slowly spiral together, giving off [[gravitational-waves]]. When they merge, neutron-rich debris turns into heavy elements: gold, platinum, iodine, uranium.",
          "In 2017 one was seen in both gravitational waves and light. In 2023, Webb found the mark of the heavy element tellurium in the glow after a [[gamma-ray-burst]].",
        ],
        facts: [["First seen with gravitational waves", "17 August 2017"], ["Fades within", "Days to weeks"], ["Makes", "A good share of the heaviest elements"]],
        pictures: ["weic2325c"],
      },
    ],
  },
  {
    id: "worlds",
    title: "Other worlds",
    intro: "Until the 1990s we knew the planets of one star. Now most stars seem to have some.",
    entries: [
      {
        slug: "exoplanet", name: "Exoplanets", is: "Planets that circle other stars.",
        text: [
          "Most are far too faint to see next to their star. We notice them because the star dims when they pass in front, or wobbles as they pull on it. The first around a Sun-like star was found in 1995.",
          "Many are unlike anything here: giants hotter than an oven that circle their star in days, and planets between Earth and Neptune in size, the most common kind found, which our Solar System lacks.",
        ],
        facts: [["Confirmed", "More than 6,000"], ["Nearest", "Around Proxima Centauri, 4.2 light-years"], ["Seen directly", "Only a few dozen"]],
        pictures: ["weic2512"], match: "exoplanet|extrasolar",
        go: { href: "/worlds", label: "Read the air of real exoplanets" },
      },
      {
        slug: "transit", name: "Transits", is: "The small dip in a star's light when a planet passes in front of it.",
        text: [
          "The depth of the dip gives the planet's size. During the crossing, a little starlight also passes through the planet's air, and each gas there removes its own colours. Splitting the light into a [[spectrum]] shows which gases they are.",
          "This is how Webb found carbon dioxide in the air of WASP-39 b, the first clear detection on a planet outside the Solar System.",
        ],
        facts: [["Earth crossing the Sun", "Dims it by 0.008%"], ["Jupiter crossing the Sun", "Dims it by 1%"], ["Only works", "When the orbit is edge-on to us"]],
        go: { href: "/worlds", label: "See how a transit works" },
      },
      {
        slug: "habitable-zone", name: "Habitable zones", is: "The range of distances from a star where a planet could have liquid water on its surface.",
        text: [
          "Too close and water boils away; too far and it freezes. For the Sun the zone surrounds the Earth's orbit. For a [[red-dwarf]] it lies closer than Mercury is to the Sun.",
          "Being in the zone does not make a world habitable. That also takes an atmosphere of the right kind. And there may be life outside it, for example in the oceans under the ice of some [[moon|moons]].",
        ],
        facts: [["Around the Sun", "About 0.95 to 1.7 times Earth's distance"], ["In TRAPPIST-1's", "About three of seven planets"], ["Life found elsewhere", "None so far"]],
        go: { href: "/worlds", label: "Compare known worlds" },
      },
    ],
  },
  {
    id: "galaxies",
    title: "Galaxies",
    intro: "Islands of stars, gas and dark matter. There are hundreds of billions within reach of our telescopes.",
    entries: [
      {
        slug: "galaxy", name: "Galaxies", is: "Huge collections of stars, gas, dust and dark matter held together by gravity.",
        text: [
          "They range from [[dwarf-galaxy|dwarfs]] with a few thousand stars to giants with trillions. Until the 1920s, many astronomers thought the Milky Way was the whole universe. Edwin Hubble settled it by measuring the distance to Andromeda.",
          "In nearly all large galaxies a giant [[black-hole]] sits at the centre. In every one, the stars are outweighed by unseen [[dark-matter]].",
        ],
        facts: [["In the observable universe", "Hundreds of billions, perhaps more"], ["Nearest large one", "Andromeda, 2.5 million light-years"], ["Main shapes", "Spiral, elliptical, irregular"]],
        pictures: ["udf-a", "potm2507a", "weic2603c"], match: "field galaxies|disk galaxies|^galaxy$",
        go: { href: "/sky", label: "See where Webb has looked" },
      },
      {
        slug: "milky-way", name: "The Milky Way", is: "Our own galaxy: a barred spiral seen from the inside.",
        text: [
          "The pale band across a dark night sky is its disc, seen edge-on from within. The Sun sits a bit more than halfway out and takes about 230 million years to go around once.",
          "At the centre is Sagittarius A*, a [[black-hole]] of about four million Suns. Dust blocks our view of it in visible light, but not in [[infrared]].",
        ],
        facts: [["Width of the disc", "About 100,000 light-years"], ["From us to the centre", "About 26,700 light-years"], ["Stars", "100 to 400 billion"]],
        pictures: ["weic2328a", "weic2520a"],
        go: { href: "/sky?ra=266.42&dec=-29.01&fov=4", label: "Fly to the Galactic Centre" },
      },
      {
        slug: "spiral-galaxy", name: "Spiral galaxies", is: "Flat, turning discs with arms where new stars light up.",
        text: [
          "The arms are not fixed objects. They are more like traffic jams: gas slows and crowds as it passes through, and the squeeze sets off new stars. Bright, short-lived blue stars then trace the pattern.",
          "Webb shows the dust between them as a web of bubbles, blown by the stars that formed there.",
        ],
        facts: [["Share", "Most large galaxies nearby"], ["Often have", "A central bar, like the Milky Way"], ["M74, pictured", "About 32 million light-years away"]],
        pictures: ["potm2208a", "potm2308a", "weic2403d", "weic2427a"], match: "spiral galax",
      },
      {
        slug: "elliptical-galaxy", name: "Elliptical galaxies", is: "Smooth, round swarms of mostly old stars, with little gas left to make new ones.",
        text: [
          "The largest galaxies of all are ellipticals, found in the middle of [[galaxy-cluster|clusters]]. They grew by swallowing their neighbours, which scrambled the orbits of their stars.",
          "Centaurus A is a nearby one caught after a meal: the band of dust across it comes from a galaxy it absorbed.",
        ],
        facts: [["Stars", "Up to trillions"], ["Colour", "Yellow to red, a sign of age"], ["M87", "Home of the first photographed black hole"]],
        pictures: ["weic2615a", "weic2615b"], match: "elliptical galax",
      },
      {
        slug: "dwarf-galaxy", name: "Dwarf galaxies", is: "Small galaxies, by far the most numerous kind.",
        text: [
          "The two Magellanic Clouds, visible to the eye from the southern hemisphere, are among dozens that surround the Milky Way. Large galaxies were built up from pieces like these.",
          "Some, like I Zwicky 18, hold gas almost as pristine as in the young universe. They let us watch, close by, how the first stars may have formed.",
        ],
        facts: [["Stars", "Thousands to a few billion"], ["Known around the Milky Way", "More than 50"], ["Dark matter", "Especially dominant in the faintest"]],
        pictures: ["potm2403a", "potm2309a", "potm2511a", "potm2405a"], match: "dwarf (compact |irregular |elliptical |spheroidal )?galax|irregular galax",
      },
      {
        slug: "colliding-galaxies", name: "Colliding galaxies", is: "Galaxies drawn together by gravity, pulling each other out of shape.",
        text: [
          "Stars are so far apart that they almost never hit each other. The gas does collide, and that sets off bursts of new stars. Tides draw out long tails, and after a billion years or so a single galaxy is left.",
          "The Milky Way and Andromeda are approaching. Recent measurements make a merger within ten billion years about as likely as not.",
        ],
        facts: [["Takes", "Hundreds of millions of years or more"], ["Direct star hits", "Practically none"], ["Often ends as", "An elliptical galaxy"]],
        pictures: ["weic2420a", "weic2208a", "weic2423a", "weic2426a", "weic2211a"], match: "interacting|merging",
      },
      {
        slug: "starburst-galaxy", name: "Starburst galaxies", is: "Galaxies making stars so fast that they will soon run out of gas.",
        text: [
          "Something, often a near miss with another galaxy, drives gas to the centre. In M82, stars form about ten times faster than in the whole Milky Way, and their winds blow gas out above and below the disc.",
          "Much of this happens behind dust, which soaks up starlight and glows in [[infrared]].",
        ],
        facts: [["M82, pictured", "About 12 million light-years away"], ["Lasts", "Tens to hundreds of millions of years"], ["Common", "When the universe was young"]],
        pictures: ["weic2612a", "potm2506a", "arp220a"], match: "starburst|ultraluminous|luminous infrared",
      },
      {
        slug: "galaxy-cluster", name: "Galaxy clusters", is: "The largest things held together by gravity: hundreds or thousands of galaxies.",
        text: [
          "The galaxies are only a few percent of the weight. More is in thin gas at tens of millions of degrees between them, and most is [[dark-matter]].",
          "All that mass bends light. A cluster works as a [[gravitational-lens]] that magnifies what lies behind it, and Webb uses them to reach galaxies it could not otherwise see.",
        ],
        facts: [["Width", "About 10 million light-years"], ["Weight", "Up to a million billion Suns"], ["Nearest large one", "Virgo, about 54 million light-years"]],
        pictures: ["weic2305a", "webb-first-deep-field", "weic2327a", "elgordo1"], match: "clusters of galaxies",
      },
    ],
  },
  {
    id: "extremes",
    title: "Extremes",
    intro: "Places where gravity wins, and what it does to light, space and time.",
    entries: [
      {
        slug: "black-hole", name: "Black holes", is: "Places where gravity is so strong that nothing gets out, not even light.",
        text: [
          "The edge is called the event horizon. It is not a surface, only a point of no return. A black hole does not suck things in: from a distance its pull is the same as that of any object of its mass. Replace the Sun with one of equal mass and the Earth would keep its orbit.",
          "Small ones are left by collapsed stars. Giant ones, millions to billions of times the Sun, sit in the centres of [[galaxy|galaxies]]. Webb has found them surprisingly heavy, surprisingly early, and how they grew so fast is an open question.",
        ],
        facts: [["Horizon of one Sun's mass", "6 km wide"], ["First picture", "M87*, published in 2019"], ["Ours", "Sagittarius A*, about 4 million Suns"]],
        pictures: ["potm2407a", "potm2604a", "weic2413a"], match: "black hole|active galactic|seyfert",
      },
      {
        slug: "quasar", name: "Quasars", is: "The blazing centres of galaxies whose giant black hole is feeding.",
        text: [
          "Falling gas spins into a disc around the [[black-hole]] and heats until it outshines all the stars of the galaxy. Although a quasar is the brightest steady light there is, its source is no bigger than our Solar System.",
          "They are so far away that they look like stars, hence the name: quasi-stellar. The most distant shone when the universe was less than 800 million years old.",
        ],
        facts: [["Brightness", "Up to hundreds of trillions of Suns"], ["Identified", "1963"], ["Heyday", "About 10 billion years ago"]],
        pictures: ["weic2217b", "potm2406a"], match: "quasar",
      },
      {
        slug: "gravitational-lens", name: "Gravitational lenses", is: "Massive objects that bend the light from things behind them, like a magnifying glass.",
        text: [
          "Einstein showed that mass curves space, and light follows the curve. A [[galaxy-cluster]] can stretch a galaxy behind it into an arc, show it several times over, or, when the line-up is perfect, draw it into a ring.",
          "Lenses let us weigh what we cannot see, including [[dark-matter]], and make distant galaxies many times brighter.",
        ],
        facts: [["Predicted by", "Einstein's general relativity"], ["First tested", "At the solar eclipse of 1919"], ["Magnifies", "Up to thousands of times for single stars"]],
        pictures: ["potm2503a", "weic2209a", "potm2609a", "questionmark1"], match: "gravitational lens|lensed",
      },
      {
        slug: "gravitational-waves", name: "Gravitational waves", is: "Ripples in space itself, made when heavy objects whirl around each other.",
        text: [
          "They stretch and squeeze everything they pass through, but by almost nothing. The LIGO detectors measured a change a thousand times smaller than a proton over 4 km. It came from two [[black-hole|black holes]] merging 1.3 billion light-years away.",
          "It is a new sense for astronomy. Merging black holes give off no light, so no telescope could have seen that event.",
        ],
        facts: [["Predicted", "By Einstein in 1916"], ["First measured", "14 September 2015"], ["Travel", "At the speed of light"]],
      },
      {
        slug: "gamma-ray-burst", name: "Gamma-ray bursts", is: "The most powerful explosions known: narrow jets from a dying star or a merger, aimed at us by chance.",
        text: [
          "Bursts longer than about two seconds mostly come from massive stars collapsing into [[black-hole|black holes]]. Shorter ones mostly come from merging [[neutron-star|neutron stars]].",
          "They are bright enough to cross the whole visible universe. In 2025, Webb identified the [[supernova]] behind one that went off when the universe was only about 730 million years old.",
        ],
        facts: [["Discovered", "1967, by satellites watching for nuclear tests"], ["Last", "Milliseconds to minutes, rarely hours"], ["Seen", "About once a day over the whole sky"]],
        pictures: ["weic2523a"], match: "gamma.?ray burst",
      },
    ],
  },
  {
    id: "universe",
    title: "The whole universe",
    intro: "Where it came from, what it is made of and what we still do not know.",
    entries: [
      {
        slug: "big-bang", name: "The Big Bang", is: "The hot, dense state the universe has been expanding from for 13.8 billion years.",
        text: [
          "It was not an explosion in space. Space itself began to stretch, everywhere at once, so there is no centre to point to. Within minutes, the first hydrogen and helium nuclei had formed.",
          "Three things support it: galaxies recede from each other, the amounts of the lightest elements match, and the afterglow, the [[cosmic-microwave-background]], fills the sky. What set it off, or whether that question makes sense, is not known.",
        ],
        facts: [["When", "13.8 billion years ago"], ["First nuclei", "Within about 20 minutes"], ["First stars", "After 100 to 200 million years"]],
        go: { href: "/deep-time", label: "Travel back in time" },
      },
      {
        slug: "cosmic-microwave-background", name: "The cosmic microwave background", is: "The oldest light there is, released when the universe was 380,000 years old.",
        text: [
          "Before that, the universe was a glowing fog. When it cooled enough for atoms to form, light could travel freely. Expansion has since stretched it from an orange glow to microwaves.",
          "It is almost perfectly even. The faint spots, one part in 100,000, are the seeds that gravity grew into every [[galaxy]].",
        ],
        facts: [["Temperature now", "2.725 degrees above absolute zero"], ["Temperature then", "About 3,000 K"], ["Found", "By accident, in 1964 and 1965"]],
        local: { src: "/scale/cmb-2k.webp", alt: "Map of the whole sky with the small temperature spots of the cosmic microwave background", credit: "ESA and the Planck Collaboration" },
        go: { href: "/scale", label: "Travel out to it" },
      },
      {
        slug: "first-galaxies", name: "The first galaxies", is: "Small, bright galaxies that ended the dark ages of the universe.",
        text: [
          "For its first hundred million years or more the universe had no stars. Webb was built to see what came next. It keeps finding [[galaxy|galaxies]] that are brighter and more numerous, at earlier times, than most models expected.",
          "The most distant confirmed so far, MoM-z14, is seen about 280 million years after the [[big-bang]]. Their light has been stretched into the [[infrared]] by [[redshift]].",
        ],
        facts: [["Record", "MoM-z14, redshift 14.44"], ["Seen as it was", "About 13.5 billion years ago"], ["Size", "Often only hundreds of light-years"]],
        pictures: ["jades5", "weic2317c", "weic2505b"], match: "high-redshift|lyman",
        go: { href: "/deep-time", label: "Race to the first galaxies" },
      },
      {
        slug: "redshift", name: "Redshift", is: "The stretching of light from distant galaxies, which tells how long it has been travelling.",
        text: [
          "While light crosses the expanding universe, its waves are stretched with it. At redshift 1 they arrive twice as long as they left; at redshift 9, ten times. Ultraviolet light becomes visible, and visible light becomes [[infrared]].",
          "Astronomers find it by looking for known patterns in a [[spectrum]] and measuring how far they have moved.",
        ],
        facts: [["Redshift 1", "Light 7.9 billion years old"], ["Redshift 10", "Light 13.3 billion years old"], ["Discovered", "1912 to 1929, by Slipher, Lemaître and Hubble"]],
        pictures: ["potm2505a", "protocluster-1"],
        go: { href: "/deep-time", label: "Try the redshift calculator" },
      },
      {
        slug: "dark-matter", name: "Dark matter", is: "Something unseen that outweighs all ordinary matter five to one.",
        text: [
          "Galaxies turn too fast for the matter we can see to hold them together, and [[galaxy-cluster|clusters]] bend light too strongly. Something else is there. It gives off no light and passes through ordinary matter, and itself, almost unhindered.",
          "The Bullet Cluster is two clusters that collided. Their gas crashed and stayed behind, but most of the mass went straight on. Despite decades of searching, no one has caught a dark matter particle.",
        ],
        facts: [["Share of the universe", "About 27%"], ["Ordinary matter", "About 5%"], ["What it is", "Unknown"]],
        pictures: ["bullet-cluster"],
      },
      {
        slug: "dark-energy", name: "Dark energy", is: "The name for whatever is making the universe expand faster and faster.",
        text: [
          "Gravity should slow the expansion down. In 1998, two teams using [[supernova|supernovae]] to measure distances found the opposite. The simplest explanation is that empty space has a small energy of its own.",
          "Recent maps of millions of galaxies hint that it may be weakening with time, but this is not settled. NASA's Roman telescope was built in large part to find out.",
        ],
        facts: [["Share of the universe", "About 68%"], ["Took over", "About 5 billion years ago"], ["What it is", "Unknown"]],
        go: { href: "/deep-time", label: "See expansion at work" },
      },
      {
        slug: "cosmic-web", name: "The cosmic web", is: "The largest pattern there is: threads of galaxies around enormous empty regions.",
        text: [
          "Gravity drew matter into sheets and threads, with [[galaxy-cluster|clusters]] where threads meet. Between them lie voids up to hundreds of millions of light-years wide with hardly any galaxies.",
          "Webb traced one early thread: ten galaxies in a line three million light-years long, only 830 million years after the [[big-bang]].",
        ],
        facts: [["Framework", "Dark matter"], ["Typical void", "Around 100 million light-years"], ["On larger scales", "The universe looks the same everywhere"]],
        pictures: ["aspire3"],
        go: { href: "/scale", label: "Zoom out to see it" },
      },
    ],
  },
  {
    id: "looking",
    title: "How we know",
    intro: "Nobody has been there. Almost all of it was read from light.",
    entries: [
      {
        slug: "light-year", name: "Light-years", is: "A distance, not a time: how far light travels in one year.",
        text: [
          "Light covers 300,000 km every second. The Moon is a bit more than one second away, the [[sun]] eight minutes, the next star four years.",
          "So looking far means looking into the past. We see Andromeda as it was 2.5 million years ago, before there were humans.",
        ],
        facts: [["One light-year", "9.46 trillion km"], ["Farthest human", "About 1.4 light-seconds, on Apollo 13"], ["Voyager 1", "About one light-day away"]],
        go: { href: "/scale", label: "Feel the distances" },
      },
      {
        slug: "infrared", name: "Infrared light", is: "Light with waves too long for our eyes, which we feel as warmth.",
        text: [
          "It matters for three reasons. It passes through dust that blocks visible light. Cool things, like [[planet|planets]] and [[brown-dwarf|brown dwarfs]], glow in it. And light from the first galaxies has been stretched into it by [[redshift]].",
          "The colours in Webb's pictures are translations: the shortest waves are shown blue, the longest red. The structures are real. Warm air on Earth glows in infrared too, which is why Webb had to go to space and stay cold.",
        ],
        facts: [["Our eyes see", "0.4 to 0.7 micrometres"], ["Webb sees", "0.6 to 28 micrometres"], ["Discovered", "By William Herschel, in 1800"]],
        pictures: ["weic2216b", "weic2218a"],
        go: { href: "/lab", label: "Colour a picture yourself" },
      },
      {
        slug: "spectrum", name: "Spectra", is: "Light spread out into its colours: the fingerprint of what something is made of.",
        text: [
          "Every kind of atom and molecule absorbs and gives off its own set of colours. A spectrum shows which are there, how hot they are and how fast they move. Helium was found this way in the [[sun]] before anyone found it on Earth.",
          "It looks less impressive than a picture and says far more. Most of Webb's data files are spectra.",
        ],
        facts: [["Tells", "Composition, temperature, speed, distance"], ["Webb can take", "More than 100 at the same time"], ["Helium seen in the Sun", "1868"]],
        go: { href: "/worlds", label: "Read real spectra" },
      },
      {
        slug: "space-telescopes", name: "Space telescopes", is: "Observatories above the air, which blurs some light and blocks the rest.",
        text: [
          "Hubble, launched in 1990, sees mostly visible and ultraviolet light. Webb, launched on 25 December 2021, sees [[infrared]] with a mirror made of 18 gold-coated segments. Roman, launched in 2026, takes pictures as sharp as Hubble's over an area at least 100 times larger.",
          "Webb and Roman stay near a point 1.5 million km from Earth, on the side away from the Sun. There, one shield can block the heat of the Sun, the Earth and the Moon together.",
        ],
        facts: [["Hubble's mirror", "2.4 m"], ["Webb's mirror", "6.5 m"], ["Roman's mirror", "2.4 m, with a very wide view"]],
        pictures: ["weic2425a", "weic2425b"],
        go: { href: "/replay", label: "Watch Webb at work" },
      },
    ],
  },
];

export const ATLAS_ENTRIES = ATLAS.flatMap((c) => c.entries.map((e) => ({ ...e, chapter: { id: c.id, title: c.title } })));
export const atlasEntry = (slug: string) => ATLAS_ENTRIES.find((e) => e.slug === slug);
