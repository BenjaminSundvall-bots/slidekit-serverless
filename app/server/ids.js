// ids.py carried over. A slide's id: two plain words, an adjective and a noun, as "quiet-otter".
//
// Every slide carries its id in its own file, on its <section id="…">, and a presentation names
// its slides by id alone, so a slide's folder can be moved or renamed by hand, with a file
// manager or git, without breaking a talk (deck-read.js keeps the id → folder index).
//
// The words are short, common, concrete and harmless, and no word sounds like another word of
// the lists (no bear/bare, no sun/son, no rose/rows), so that an id read aloud or typed from
// memory is the right one. A new id is drawn at random among about a million pairs and checked
// against the ids the library has; only when a pair is taken many times over does it get a
// number ("quiet-otter-2"). Two libraries that never meet can draw the same pair; a merge or a
// hand copy then shows a duplicate, which the tool repairs on load (the newer slide gets a fresh
// id, with a notice), so a duplicate is never resolved silently.
//
// The word lists were in ids.py itself, not in a file of the tool, so they are here too, word for word (a static
// host does not have to carry app/backend/). Nothing here reads a file: every function is sync, as in Python.
(function (root) {
  "use strict";
  const S = root.SlideServer;
  const ids = S.ids = S.ids || {};
  const words = (strings) => strings[0].split(/\s+/).filter(Boolean);  // """…""".split()

  const ADJECTIVES = words`
agile airy amber ample azure balmy bold brave breezy brief bright brisk broad bubbly busy calm
candid carved cheery chief chilly civic clean clear clever cloudy cosy crisp curly curved daily
dainty dapper deep deft dense dewy direct dotted downy dry dusky eager early easy elated empty
even exact faint fancy fast feisty first fizzy fleet fluffy fond formal fresh frosty frugal
full funny fuzzy gentle giant glad glossy golden good grand grassy green happy hardy hasty hazy
hearty heavy hidden hilly honest humble icy ideal inner ivory jolly jovial joyful keen kind
large leafy level light lilac little lively local lofty loud loyal lucid lucky lunar lush
magic major mellow merry mighty mild minty misty modern modest mossy narrow neat nimble noble
north outer oval plucky plush polar polite prime proper proud pure quick quiet quirky rapid
rare ready regal rosy round royal ruby rustic sage sandy scenic sharp shiny silent silky silver
simple sleek slim smart smooth snowy snug soft solar solid sonic spare spicy spry steady steep
still stout sturdy sunny super swift tall tame tangy teal tender tidy tiny tough true upbeat
urban valid vast velvet vivid warm wavy west windy wise witty woody woolly young zany zesty
zippy
`;

  const NOUNS = words`
otter badger beaver bison falcon ferret finch gecko heron ibis jackal koala lemur llama magpie
marten mink newt osprey panda parrot puffin quail rabbit raven robin salmon seal shrew snail
squid stork swan tapir tiger trout turtle viper walrus wombat yak zebra owl fox wolf crane
eagle egret emu gull hawk lark mole moth orca pony wren crab clam eel cod carp perch pike bat
cat dog hen duck goose mouse lamb camel hippo rhino coyote dingo gibbon hyena impala jaguar
kiwi ocelot okapi oriole plover possum stoat vole yeti beetle cricket hornet mantis cicada
dragon bunny kitten puppy foal calf cub chick owlet acorn aspen birch cedar clover daisy elm
fern fig hazel holly iris ivy kelp lily lotus maple moss oak olive orchid palm pine poppy
spruce tulip willow basil cactus mint nettle apple cherry lemon lime mango melon peach quince
grape walnut almond pepper carrot radish turnip celery bean squash onion garlic anchor anvil
arrow atlas badge banjo barrel basket beacon bench bottle bridge brook bucket button cabin
candle canoe canyon castle cave chalk cliff cloud comet copper coral cove crater crown cup
delta dome drum dune ember engine fjord flag flute forest fossil garden geyser globe grove harp
helmet hill island jar jewel kettle kite ladder lagoon lake ledge lens lever meadow mesa meteor
mirror moon nest oasis ocean orbit paddle pebble pencil piano pillar planet pond prism pulley
quartz quill raft ridge river rocket saddle shell sled slope spark spoon spring star stone
storm stream summit table teapot thimble thunder timber torch tower trail tunnel valley vase
violin wagon well whistle window zephyr basin bay canal dock field inlet knoll marsh reef shore
cobble marble opal topaz jade onyx garnet
`;

  // What a slide's id may be when it is written by hand: lower-case letters, digits and single dashes.
  ids.ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
  ids.MAX_LENGTH = 64;

  // Since 2026-12-01 the lists are longer (Benjamin: about a million pairs, so that two libraries
  // merged rarely draw the same pair: with 50 new slides on each side, the chance of a clash went
  // from about 5% to under 0.3%). Every word stays short (at most 7 letters), plain and harmless.
  const MORE_ADJECTIVES = words`
able abloom acute adept afloat ageless airborne alert alpine amiable amused ancient angular arctic ardent artful
astute atomic august avid awake aware basic beaming benign blissful blithe blond blooming blushing boreal bouncy
boxy brassy brawny breathy bronze bushy buttery cable calming candied capable carefree caring casual cedar central
chalky charming chatty cheerful chic chummy cinder citrus classic clayey cobalt cocoa coastal comfy comic common
compact cool copper coral cordial correct cosmic cotton courtly cozy creamy creative crimson crunchy cubic cuddly
curious cushy cyan dandy daring dashing dawning decent defiant delft devoted diligent dimpled discreet docile domed
dreamy driven dulcet dusty dutiful earnest earthy easeful edgy elegant elfin elite eloquent emerald eminent endless
epic equal ethical exotic expert fabled fair faithful famous farthest festive fiery fine fit fitting flaky
flat fleecy flinty floral fluent flying focal folksy foremost forest frank free frilly frisky frothy fruity
fudgy fulsome furry gallant gauzy gifted gilded gingery gleaming glowing gold graceful gracious granite grateful gritty
grounded growing guided gusty handy hardwood harmonic hatted healthy helpful herbal heroic hexagon highland hip homely
honeyed hopeful hourly huge humming hushed iced iconic idle indigo inked inland instant intent iron jade
jaunty jazzy jeweled jumbo just kindly kingly knitted knotty lacy laden lake lanky laser latest lavish
lawful lean learned leggy lemony lenient lilting limber linen lissom literal lithe lofted logical lovely lowland
lucent luminous lyric maple marble marine massive matte mature measured mental merciful metal metric mindful minor
mint mirthful mobile molten mosaic motley moving musical mutual native natural nautical navy nearby nectar needed
nifty nightly nodding normal notable novel oaken oaten obvious ocean ochre odd olive open opal optimal
orange orbital ornate overt padded paper parallel patient peachy pearly pebbly peppy perky pewter pine pinto
placid plaid plain playful pleasant pliant plump poetic pointed polished popular portly pretty pristine prompt prudent
punchy purple quaint quilted radiant rainy rapt raw reedy refined relaxed reliable remote resolute restful rich
ridged right rigid ripe rising robust rocky rolling roomy rooted rousing ruddy rugged rural rusty sacred
salty satin scarlet scholarly seasoned secure sedate sepia serene settled shady shapely sheer shining short shy
sienna silken sincere singing skilled sky slender slight sloped smiling snappy social soothing sought sound south
spacious sparkly speedy spiral splendid sporty spotted spring square stable starry stately sterling stony storied striped
strong subtle sugary suitable summery sunlit superb supple sure sweet tactful talented tawny tea tempered tepid
terse thankful thorough thrifty tiled timely tinted topaz tranquil trim tropic trusty tufted tuneful twin ultra
unique united upper useful usual vaulted verdant vernal vital vocal wakeful wanted watery waxen wealthy weekly
welcome wheaten whole wild willing winged winning wintry wired wishful wooden worthy yellow youthful zealous zen
able-bodied
`;

  const MORE_NOUNS = words`
acorn adder agate alder almond anchor anemone angel anise antler anvil apple apricot apron arbor arch
archer arrow aspen aster atlas atoll attic auger aurora avocado awning axle bagel bamboo banjo banner
barley barn barrel basil basin basket baton bay bazaar beacon bead beagle beam bean bell bench
berry bicycle birch biscuit bishop blanket blossom boat bobcat bongo bonnet boulder bow bramble branch brook
broom bucket bud buffalo bugle bulb bunny buoy burrow butter button buzzard cabin cable cactus camel
camera canal candle canoe canyon cape cardinal cargo carrot cart castle catkin cedar cello chalk chapel
cheese cherry chess chestnut chime chimney chisel cider cinnamon circle citrus clarinet cliff clock clover cobalt
cobble coconut colt comet compass condor cookie copper coral cork corn cottage cotton cougar cove coyote
crayon creek cricket crocus crown crystal cub cucumber cupcake curlew cymbal cypress dahlia daisy dawn deer
delta desk dew dingo dock dolphin domino donkey dove dragon drum dune easel echo eclipse elk
elm ember engine falcon fable fawn feather fennel fern ferry fiddle fig fjord flag flame flint
flute fog forest forge fountain frigate frog gable galaxy garden garnet gazelle geyser ginger giraffe glacier
glade globe glove goat gondola goose gopher grain granite grape grove guitar hammer hamlet harbor harp
harvest hazel hedge helmet hemlock hermit hickory hill hippo hive holly honey hornet horse husky hyacinth
iceberg igloo iguana inlet iris island ivy jacket jaguar jasmine jay jelly jetty jewel journal juniper
kayak kelp kernel kettle kite kiwi knoll ladder lagoon lake lamp lantern larch lasso latch laurel
lava leaf ledge lemon lentil leopard lettuce lilac lily lime linden linen lion lizard lobster locket
lodge loom lotus lute lynx mango mantis maple marble marigold marsh mast meadow melon mesa meteor
mill mint mitten moon moose mortar moss mountain muffin mule mural mushroom nectar needle nest nettle
nickel nook nutmeg oak oasis oar oat ocelot olive onion opal orange orbit orchard orchid oriole
otter oven paddle pagoda palm pansy panther papaya parsley pasta path peach peak peanut pear pebble
pecan pelican pencil penguin pepper petal piano pickle pigeon pillow pine pinwheel pistachio plum pond poppy
porch prairie prism puma pumpkin quarry quartz quill quilt radish raft rainbow raisin rampart ranch reed
reef ridge river rocket rooster rose rudder saddle saffron sage sail sapling satchel scarf schooner scroll
seashell sequoia shovel sierra sitar sled sloth sparrow spindle spruce squash star stone strawberry stream summit
sunflower swallow sycamore tablet tambour tangerine teapot tent thicket thimble thistle thrush thyme timber toad token
torch tortoise totem tower trellis trolley trumpet tulip tundra turnip ukulele umbrella urchin valley vane vault
velvet vessel village vine violet violin volcano wagon walnut wand warbler water wave weasel wheat wheel
whistle willow window wisteria wolf woodpecker yarn yew yogurt zephyr zinnia abacus alcove amulet arena armadillo
artichoke asterisk axolotl bakery balcony ballad balloon bandana barnacle beetle beret blender blimp bloom bluebell bobbin
boulevard bracelet brick bridge brioche bronco buckle bunker burrito cabbage caboose cairn calendar caliper cameo canopy
caramel caravan carousel cashew catapult cauldron celery chalet chariot cheetah chickpea chipmunk chowder cicada citadel clipper
cloud cobra cocoa coffee collar comb conch corner cornet cradle crater crescent croissant crossing crumpet cupola
custard cutlass dandelion daybreak decoy dewdrop diamond dinghy dipper donut doorbell dormouse dragonfly drizzle dumpling dynamo
eggplant elephant emerald envelope escalator estuary falafel fanfare feast festival firefly flamingo flapjack flask flicker floret
flotilla fondue footbridge fossil foxglove fresco fritter fudge gadget galleon garland gazebo gingko glider goblet goldfinch
gooseberry gorilla gramophone granola grasshopper gravel griddle guava gumdrop haddock hailstone hammock hamster hangar harmonica hatchet
hayloft headland hedgehog heron hilltop hobby hopscotch horizon hourglass hummus icicle inkwell jamboree javelin jellybean jigsaw
jukebox jumper kangaroo keel keystone kingfisher kipper kiosk kitten knapsack lacewing ladle lamb landmark lanyard lapwing
lark lattice lemonade library lighthouse limerick lollipop longboat lozenge lullaby macaroon magnet mallard mandolin manor maraca
marmot marzipan mascot meerkat megaphone meringue metronome milestone minnow mirror moccasin monsoon moped mosaic muesli muskrat
napkin narwhal nightjar noodle notebook nugget oatmeal observatory ocarina octopus omelet orbit organ ostrich outpost owlet
oyster pancake panda parasol parfait parka parrot passport pastry pavilion peacock peapod pepper periscope pheasant pickaxe
pinecone pinnacle pioneer pirouette pitcher planet platypus plaza pocket polka pomelo poncho popcorn porcupine porridge postcard
potato pretzel puddle puffin pulley puppet quokka quiver raccoon radar raindrop rambler rattle raven recorder reindeer
ribbon riddle rivulet robin rosebud rowboat ruby sandal sandbar sapphire sardine satellite sawmill scallop scooter seagull
seahorse seaweed sextant shamrock sherbet shoreline signpost silo skylark skyline slipper snowdrop snowflake sombrero sonnet souffle
spaniel sparkler spatula spinnaker sponge spoon sprocket squirrel stagecoach starling steamer sundial sundae sunrise swan sweater
tadpole tambourine tandem tapestry teacup telescope terrace terrier thermos thunder tiara timpani toboggan toffee tomato toucan
tractor trampoline treetop tricycle trinket trombone tugboat turbine turret tuxedo unicorn vanilla veranda vineyard voyage vulture
waffle walrus wardrobe waterfall weathervane wheelbarrow whirlwind wigwam windmill wombat wren yacht yodel
`;

  const LAST_ADJECTIVES = words`
afar airtight aligned allied amber balanced banded beamy blazing blended bloomy braided brightest briny buoyant
caped carved chosen clement coiled combed coral crafted creased crested crowned cupped daisied dappled domed
dovish dreamt dulcet elfish ember evenly fabled fabric feathery fenced fielded flecked fleet fluted foamy
forged freckled fringed frosted gabled gardened gingham glassy gliding grained graphic gridded hallowed
hammered heathery honest hooded hopping hued humid inlaid jumpy kilted knitted lantern latticed leafed
lettered lined lit looped lucky marbled masted meadowy milky mirrored misted moonlit moored mossed nested
`;

  const EVEN_MORE_NOUNS = words`
abbey acrobat adobe aerie airship alpaca altar amber anchovy ant antelope apiary aqueduct arcade archway ark
armchair ash attic auk avenue aviary backpack badge bagpipe baker ballet banana bandit bangle bank banyan
barge baron basalt bassoon bath bauble beaker beanie beech beeswax beet begonia belfry belt beret bib
bison blade bluff boar bobsled bolt bonfire bongo bookend boot bottle boulder bowl bowler box bracket
braid brass bread breeze brim brine broth brush bubble buckwheat buffet bulldog bumper bundle bungalow burner
bush bustle butte buzzer cab cafe cage cake calf calico camp canary canister cannon cap capstan
carafe carnival carol carpet cascade cashmere cask cat cattail cavern cellar cereal chair chamber chamois channel
chapter chard chariot charm chart cherub chick chicory chili chime chin chip chorus chutney cinema cistern
citadel city clam clay cleat clerk cloak closet coach coast coat cobbler cockle cocoon coin colony
column comma conifer cooper copse cosmos cot couch counter court cowbell cowboy cracker craft cranberry crane
crate creel crepe crest crib crocodile crock crook crow crumb crust cube cuckoo cuff cup curd
curtain cushion cutter cymbal dace dairy dam damson dart dash dawn daylily deck den depot derby
desert dial diary dice dill diner dinosaur disc ditch diver dome door dory dough dragnet drake
drawer dresser drift drill dromedary drop drover duck duet duffel dugout dulcimer dusk dust eagle earth
easel eave eclair edge eider elbow elder elk elver ember emblem engine ermine estate ewer fabric
fair falls fan farm fender ferret fiesta fife figure filbert fin finch fir fire fish flagon
flannel flare fleet flock floor flora fluke foal foam fob foghorn folder folio font footpath forest
fork fort fox frame freesia fringe frost fruit funnel furrow gale gallery gannet gap garage gate
gauge gear gem geranium gherkin gift gill gimlet ginkgo glass glen glider gnome goblet gong gorge
gourd gown granary grass grebe griffin grill grotto grouse grub gully gumball gust habit haddock hairpin
hall halter ham hamper hand handle hangar harness hatch haven hawk hay heath heather heel helm
herb herd hermit hinge hob hoe hog holly home hood hook hoop hop horn hosta hotel
hound house hub hull hummock hunter hut icon idea inn insect iris islet ivory jackdaw jam
jar jasper jeep jersey jester jib jig jingle jockey jug juice jungle kale keep kennel kestrel
kettle key kid kiln kilt kimono king kitchen knife knight knob knot label lace lad lagoon
lamb lancet land lane lantern lap larder lariat latte lawn leash ledger leek legend lens letter
levee lever lichen lid lift lighter limpet line liner lintel lion litter lobby lock locust loft
log loop lorry lotus lounge lupin lure mace mackerel madder magnolia mail mallet manatee mane manger
mangrove mansion map marina market marmalade marquee marten mask mason mat match maze medal medley melody
merlin mesh midge mile milk millet mineral mint minstrel mirage mist moat mocha model mollusk monarch
monk monkey moor mop morel moth motor mound mouse mouth mug mulberry mussel muzzle myrtle nail
nap narcissus navel net newt nib nickel nightcap nimbus nomad noon norm nose note nursery nut
oaklet oarlock oboe ocean ogre okra omelet onyx opera oracle orbiter organza oriel osprey otter ounce
outlet oval owl ox packet pad page pail pail palace palette pan pane panel panpipe paper
parade parcel park parlor parrot party pastel patio pea pearl peat pedal peg pen penny peony
perch pestle pet pew pheasant pier pig pike pilot pin pinch pipe pique pita pitch pixie
pizza plank plate plaza pleat plinth plover plow plume pod poet pole polo pool poplar port
portal post pot pouch prawn press prince print prow pudding pug pulsar pump pup purse quail
quay queen quince rabbit rack radio rafter rail rain rake ram ramp range rapids rasp ray
razor reader realm reel relay relic rhubarb rib rice rim rind ring rink robe rock rod
roll roof room root rope rotor route rover rowan rug rye sable sack salad salmon salt
sampler sand sash sauce sauna saw scale scone scoop scout screen seal seed shack shade shale
shawl shed sheep shelf shell shield shrimp shrub shutter silk sill sink siren skate skiff skillet
sky slate sledge slope smock snipe socket sofa soup spade spark spear spice spire spool spout
spring sprout spur stable stag stair stamp stand starfish statue steeple stem step stew stile stool
stove straw string stump suede sugar suit supper sushi swing sword table tack taco tag talon
tank taper tapir target tart tassel tavern teal temple terrapin thatch thorn thread throne tide tiger
tile tin toast toga tome tongs tool top torte towel town toy track trail train tray
tree tribe trout trowel truck trunk tub tuba tuft tug tulle tuna tunnel turf tutu twig
unit urn valve van vase veil vest vial vicar villa viola visor vista vole wafer waltz
wasp watch wax weir well whale wharf wick wicket widget wig wigeon wing wink wire wok
wool workshop wreath yard yawl yeti yolk yurt zebra zest zither zone
`;

  const SHORT_NOUNS = words`
abbot adze alley amp apex arbor aria arrow aspic auger awl bale bard basin batik bay beret berth bevel bin blimp blini
bloc bluet boa bog bolero bonbon bongo bough brad brie brig brioche broch brooch buck buggy bulb bun bunk burl bust
cabana cachet cairn camber canto carob carp caster caviar cello chai chalet chard chert chives chorale cider cinch
cleft clog coil cola colt cone conga coop cosmos crag cress crumpet cumin curlew cutlet dado daub decal diode divan
dobro dodo dolly dowel dray drey druid dryad duvet eddy egret elver emu epee etude facet fador fajita fedora felt
fescue fiber fillet finial fjord flax flick floe flume fondue fresco frond fusil gaff galley gamut gecko gelato gimbal
gleam glee glyph goby gouda gouge gravy grits gulch gumbo gusset halo hasp hazel helix heron hobnob hoopoe hosel howdah
humus iamb ingot inkpot jabot jerkin jicama jowar junco kebab kepi kerf kiwano knave koi kudu lamprey lanai larkspur
lathe lemur levin linnet loach loden luge lupine macaw madras mahout marlin matcha mazurka medlar millrace minuet
mocha mohair motet mousse mudlark naiad nougat obelisk ocelot offing oolong orzo paddock paella panini papyrus parsnip
pecan pekoe pergola petrel pinafore pippin piton plinth polenta pomade pompom poplin posset praline puffin quahog
quinoa ragout raita ramekin ravioli rebec redwood ricotta risotto roan rondo rowel ruffle rumba sachet salsa samosa
sandbox sapphic sarong satay scherzo sconce scull sedge sepal sequin sherpa shoal sinew skein skerry sloop smelt soba
sorbet sorrel spinet spruce strudel stucco sumac swale tabla tahini taiga tamale tamarin tango tapioca tartan tatami
teasel tempo thicket tiffin tiki toucan trivet truffle tumbler tureen tussock tweed umber valise vellum vetch vireo
wadi wasabi wattle whelk whimbrel wicker wildcat wimple wombat yuzu zinnia ziti zucchini
`;

  // Words that sound like another word of the lists, or read badly in an id, are left out.
  ids.SOUND_ALIKE = new Set([
    "bare", "bear", "son", "sun", "rows", "rose", "hare", "hair", "flour", "flower", "dear", "deer", "berry", "bury",
    "knot", "not", "knight", "night", "pear", "pair", "sail", "sale", "tail", "tale", "seal", "seel", "able-bodied",
    "cymbal", "symbol", "mussel", "muscle", "bow", "bough", "sea", "see", "plain", "plane", "dew", "due", "lute",
    "loot", "colonel", "kernel", "cord", "chord", "gilded", "guilded", "metal", "medal", "hoarse", "horse", "idle",
    "idol", "fair", "fare", "cedar", "seeder", "tea", "tee", "jay", "ray", "cool", "hip", "odd", "raw", "rigid",
    "wanted", "laser", "fine", "lowland", "angel", "bishop", "token", "cobalt", "citrus", "copper", "olive", "orange",
    "lake", "zen", "native", "mental", "ethical", "ogre", "bandit", "hog", "pig", "nap", "norm", "kid", "lad", "monk",
    "vicar", "king", "queen", "prince", "baron", "tribe", "cannon", "sword", "razor", "knife", "dart", "spear",
    "talon", "mace", "crook", "jester", "pew", "pail", "hall", "haul", "real", "reel", "fador", "sapphic", "fusil",
    "levin", "naiad", "knave", "druid", "sapphic", "bust", "hobnob", "whale", "wail", "tide", "tied", "beech",
    "beach", "reed", "read", "thyme", "time", "lantern", "fabric", "ember", "coral", "evenly", "brightest", "afar",
    "honest", "lit", "lucky", "steel", "steal", "plum", "plumb", "nose", "knows", "brake", "break", "mail", "male",
    "waist", "waste", "cereal", "serial", "vane", "vein", "vain", "peak", "peek", "quay", "key", "lox", "loch",
    "lock", "wade", "weighed",
  ]);

  const _words = (lists, longest = 7) => {
    const out = [], seen = new Set();
    for (const list of lists) {
      for (const word of list) {
        // (word.isalpha() and word.islower(): the lists are plain ASCII)
        if (/^[a-z]+$/.test(word) && word.length <= longest && !ids.SOUND_ALIKE.has(word) && !seen.has(word)) { out.push(word); seen.add(word); }
      }
    }
    return out;
  };

  ids.ADJECTIVES = _words([ADJECTIVES, MORE_ADJECTIVES, LAST_ADJECTIVES]);
  // (A word that is both, as "jade", is an adjective only: so no id reads "jade-jade".)
  {
    const adjectives = new Set(ids.ADJECTIVES);
    ids.NOUNS = _words([NOUNS, MORE_NOUNS, EVEN_MORE_NOUNS, SHORT_NOUNS]).filter((w) => !adjectives.has(w));
  }

  ids.valid = (slide_id) => typeof slide_id === "string" && slide_id.length <= ids.MAX_LENGTH && ids.ID.test(slide_id);

  // secrets.choice: one of the list, by the browser's own randomness (Math.random where there is none).
  const choice = (list) => {
    if (root.crypto && root.crypto.getRandomValues) {
      // (a draw beyond the last whole multiple of the list's length is drawn again, so every word is as likely)
      const limit = Math.floor(0x100000000 / list.length) * list.length, drawn = new Uint32Array(1);
      do { root.crypto.getRandomValues(drawn); } while (drawn[0] >= limit);
      return list[drawn[0] % list.length];
    }
    return list[Math.floor(Math.random() * list.length)];
  };

  /** A new id that is not in `taken` (the ids the library has: a list, a Set, or anything that can be gone through). */
  ids.fresh = (taken = []) => {
    taken = new Set(taken && typeof taken[Symbol.iterator] !== "function" ? Object.keys(taken) : taken);  // (a table of ids is taken by its keys)
    for (let i = 0; i < 200; i++) {
      const made = `${choice(ids.ADJECTIVES)}-${choice(ids.NOUNS)}`;
      if (!taken.has(made)) return made;
    }
    const base = `${choice(ids.ADJECTIVES)}-${choice(ids.NOUNS)}`;
    let n = 2;
    while (taken.has(`${base}-${n}`)) n += 1;
    return `${base}-${n}`;
  };

  ids.pairs = () => ids.ADJECTIVES.length * ids.NOUNS.length;
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing. (`_words` takes its lists as one list, since `longest` follows them.)
