// Blog category pages (/{lang}/{blog}/category/<slug>): name, introduction (150-250 words, engineering content only,
// no business claims) and the text of the link to the matching service page, per language. Shared by the Worker
// renderer (middleware/renderers/blogCategory.ts) and the React page (src/pages/BlogCategory.tsx).
import type { Lang } from '../types';
import type { BlogCategory } from '../blog';
import type { BlogCategoryCopy } from './blogLabels';

export const BLOG_CATEGORY_COPY: Record<Lang, Record<BlogCategory, BlogCategoryCopy>> = {
  en: {
    'cnc-machining': {
      name: 'CNC machining strategy',
      service: 'CNC machining service',
      intro: [
        'CNC machining removes material from a solid block, bar or plate, either with rotating cutters (milling) or by turning the workpiece against a fixed tool (turning). What a machine can reach, how stiff the set-up is and which cutting tools fit into the geometry all limit what is practical. That is why decisions made in CAD, long before a part reaches the machine, settle much of its cost and accuracy.',
        'The articles in this topic cover the questions engineers face before a part is cut: when five-axis access is worth it compared with several three-axis set-ups, how internal corner radii follow from the cutter diameter, why deep pockets and thin walls cause chatter, and how hole depth, thread type and edge breaks change machining time. They also explain how to specify tolerances and surface roughness, because limits tighter than the function needs add slower finishing passes and more inspection.',
        'Further articles deal with workholding and datum strategy for parts that need several set-ups, with processes that complement milling and turning such as wire and sinker EDM, and with material-specific strategies for titanium, magnesium, ceramics and hardened steel, where tool wear and heat control change the approach.',
        'The common thread is to settle these questions in the CAD model before a drawing is released, while a change still costs little, so that the part is easier to fixture, faster to cut and simpler to inspect.',
      ],
    },
    'casting': {
      name: 'Die casting and metal casting',
      service: 'All manufacturing services',
      intro: [
        'Metal casting produces near-net-shape parts by pouring or injecting molten metal into a mold. High-pressure die casting suits thin-walled aluminium, zinc and magnesium parts in larger quantities. Sand, investment, shell and permanent-mold casting cover larger parts, steels and cast irons, and lower volumes. Each process has its own limits for wall thickness, draft, achievable tolerances, surface finish and internal porosity.',
        'This topic explains how to design castings that fill completely and solidify soundly: uniform walls, generous radii, ribs instead of thick sections, cored holes of sensible depth and draft angles suited to the process. It compares alloys such as A380 and A356 aluminium or the Zamak zinc grades, discusses the realistic tolerances given in the NADCA guidelines, and covers heat treatment, vacuum impregnation of porous castings, X-ray and CT inspection, plating and painting.',
        'Other articles look at gating, overflows and parting-line placement, at when critical faces have to be machined after casting and how to design cast-in datums for that, and at where the cost break-even point between casting and CNC machining lies for a given quantity.',
        'The common thread is to settle these questions before the pattern or die is made, because a change to a finished casting tool is slow and expensive, while a change in the CAD model costs almost nothing.',
      ],
    },
    'sheet-metal': {
      name: 'Sheet metal and fabrication',
      service: 'Sheet metal service',
      intro: [
        'Sheet metal parts start as flat blanks that are cut by laser, punch or waterjet and then bent, formed and joined. Because every feature is made from a sheet of constant thickness, the design rules differ from machining: the bend radius, the bend allowance and the distance of holes and slots from a bend line decide whether a part can be formed without cracking or distortion.',
        'This topic explains how to calculate flat patterns with the K-factor, how to size bend and corner reliefs, how grain direction and alloy temper affect the minimum bend radius, and how to compensate for spring-back in stainless steel. It compares joining methods such as spot welding, TIG welding, clinching, riveting and self-clinching fasteners, and shows how weld sequence planning keeps the distortion of large assemblies under control.',
        'Further articles cover enclosures and sealing, ventilation patterns and louvers, hems and stiffening features against oil canning, laser cutting compared with punching and waterjet cutting, progressive die stamping for higher volumes, the build-up of powder coating, and how tolerances add up across several bends.',
        'The common thread is to settle these questions before the flat pattern is released, so that the part bends as drawn, fits its mating parts and needs no rework at assembly.',
      ],
    },
    'injection-molding': {
      name: 'Tooling and injection molding',
      service: 'Injection molding service',
      intro: [
        'Injection molding forces molten thermoplastic into a closed steel or aluminium mold, where it cools and is ejected as a finished part. The mold is the main investment, so the part has to be designed for the tool: uniform wall thickness, draft on faces parallel to the direction of mold opening and a sensible gate position prevent most sink marks, warpage and visible flow lines.',
        'The articles here cover design rules for ribs, bosses, snap fits and living hinges, how undercuts and internal threads are released with side actions, lifters, unscrewing or collapsible cores, and how gate location, runner systems and cooling channels influence part quality and cycle time. They also compare soft and hard tooling, two-plate and three-plate molds, family molds, overmolding, insert molding and multi-shot molding.',
        'Material topics complete the picture: drying moisture-sensitive resins such as polycarbonate, PBT and nylon, regrind ratios, glass-filled grades and their warpage, bioplastics, color matching between batches, and the cleanroom and traceability requirements of medical-grade molding.',
        'The common thread is to settle these questions before steel is cut, because changing a finished mold costs far more than changing the part design in the CAD model.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materials and surface engineering',
      service: 'Surface finishing service',
      intro: [
        'Material and surface treatment are often chosen late, yet they decide strength, weight, corrosion behavior, wear and how easily a part can be made. Comparing grades by their standard properties, such as tensile strength, hardness, density and thermal conductivity, is the first step. The second is checking how the material machines, forms or molds, and what a heat treatment or coating does to its dimensions.',
        'The articles in this topic compare common engineering metals and plastics, for example aluminium 6061-T6 and 7075-T6, stainless steel 304 and 316L, titanium grades 2 and 5, brass C360, beryllium copper, acetal, nylon, PEEK and UHMW polyethylene. They explain heat treatments such as precipitation hardening, nitriding, cryogenic treatment and stress relieving.',
        'Surface treatments get the same attention: anodizing types II and III, hard and PTFE-impregnated anodizing, passivation, electroless nickel, zinc and zinc-nickel plating, black oxide, chemical conversion coatings, blasting and polishing. Each article sets out the trade-offs, names the relevant standard where one exists and explains the effect on tolerances and finished dimensions.',
        'The common thread is a complete specification on the drawing: material grade, condition, surface treatment and the standard it refers to, so that the finished part can be checked against it.',
      ],
    },
  },
  de: {
    'cnc-machining': {
      name: 'CNC-Bearbeitungsstrategie',
      service: 'CNC-Bearbeitung',
      intro: [
        'Bei der CNC-Bearbeitung wird Material von einem massiven Block, einer Stange oder einer Platte abgetragen, entweder mit rotierenden Werkzeugen (Fräsen) oder indem sich das Werkstück gegen ein feststehendes Werkzeug dreht (Drehen). Was die Maschine erreicht, wie steif die Aufspannung ist und welche Werkzeuge in die Geometrie passen, begrenzt das Machbare. Deshalb legen Entscheidungen im CAD, lange bevor ein Teil auf die Maschine kommt, einen großen Teil von Kosten und Genauigkeit fest.',
        'Die Artikel zu diesem Thema behandeln die Fragen, die sich vor dem ersten Schnitt stellen: wann sich die Fünfachsbearbeitung gegenüber mehreren Dreiachs-Aufspannungen lohnt, wie Innenradien aus dem Fräserdurchmesser folgen, warum tiefe Taschen und dünne Wände zu Rattern führen und wie Bohrungstiefe, Gewindeart und Kantenbrüche die Bearbeitungszeit verändern. Sie erklären auch, wie Toleranzen und Oberflächenrauheit angegeben werden sollten, denn engere Grenzen als funktional nötig bedeuten langsamere Schlichtgänge und mehr Prüfaufwand.',
        'Weitere Artikel befassen sich mit Spanntechnik und Bezugsstrategie für Teile mit mehreren Aufspannungen, mit Verfahren, die Fräsen und Drehen ergänzen, etwa Drahterodieren und Senkerodieren, sowie mit werkstoffspezifischen Strategien für Titan, Magnesium, Keramik und gehärteten Stahl, bei denen Werkzeugverschleiß und Wärmeführung das Vorgehen bestimmen.',
        'Der rote Faden: Diese Fragen im CAD-Modell klären, bevor eine Zeichnung freigegeben wird, solange eine Änderung noch wenig kostet, damit sich das Teil leichter spannen, schneller bearbeiten und einfacher prüfen lässt.',
      ],
    },
    'casting': {
      name: 'Druckguss und Metallguss',
      service: 'Alle Fertigungsleistungen',
      intro: [
        'Beim Metallguss entstehen endkonturnahe Teile, indem flüssiges Metall in eine Form gegossen oder eingespritzt wird. Der Hochdruck-Druckguss eignet sich für dünnwandige Teile aus Aluminium, Zink und Magnesium in größeren Stückzahlen. Sandguss, Feinguss, Maskenformguss und Kokillenguss decken größere Teile, Stähle und Gusseisen sowie kleinere Stückzahlen ab. Jedes Verfahren hat eigene Grenzen für Wanddicke, Entformungsschrägen, erreichbare Toleranzen, Oberflächengüte und innere Porosität.',
        'Dieses Thema erklärt, wie Gussteile so konstruiert werden, dass sie vollständig füllen und fehlerfrei erstarren: gleichmäßige Wände, großzügige Radien, Rippen statt Materialanhäufungen, vorgegossene Bohrungen mit sinnvoller Tiefe und zum Verfahren passende Entformungsschrägen. Verglichen werden Legierungen wie die Aluminiumlegierungen A380 und A356 oder die Zamak-Zinksorten, die realistischen Toleranzen nach den NADCA-Richtlinien werden erläutert, ebenso Wärmebehandlung, Vakuumimprägnierung poröser Gussteile, Röntgen- und CT-Prüfung, Galvanisieren und Lackieren.',
        'Andere Artikel behandeln Anschnitt, Überläufe und die Lage der Formteilung, die Frage, wann Funktionsflächen nach dem Gießen bearbeitet werden müssen und wie man dafür angegossene Bezugsflächen vorsieht, sowie den Punkt, an dem sich Gießen gegenüber CNC-Bearbeitung bei einer bestimmten Stückzahl rechnet.',
        'Der rote Faden: Diese Fragen klären, bevor Modell oder Druckgießform gebaut werden, denn eine Änderung an einem fertigen Gießwerkzeug ist langwierig und teuer, während eine Änderung im CAD-Modell fast nichts kostet.',
      ],
    },
    'sheet-metal': {
      name: 'Blechbearbeitung und Fertigung',
      service: 'Blechbearbeitung',
      intro: [
        'Blechteile entstehen aus ebenen Zuschnitten, die per Laser, Stanzen oder Wasserstrahl geschnitten und anschließend gebogen, umgeformt und gefügt werden. Weil jedes Merkmal aus einem Blech konstanter Dicke entsteht, gelten andere Konstruktionsregeln als bei der Zerspanung: Biegeradius, Biegezugabe und der Abstand von Bohrungen und Schlitzen zur Biegelinie entscheiden, ob sich ein Teil ohne Risse oder Verzug umformen lässt.',
        'Dieses Thema erklärt, wie Abwicklungen mit dem K-Faktor berechnet werden, wie Biege- und Eckfreistiche zu bemessen sind, wie Walzrichtung und Werkstoffzustand den kleinsten Biegeradius beeinflussen und wie sich die Rückfederung bei Edelstahl ausgleichen lässt. Verglichen werden Fügeverfahren wie Punktschweißen, WIG-Schweißen, Clinchen, Nieten und Einpressmuttern, und es wird gezeigt, wie eine geplante Schweißfolge den Verzug großer Baugruppen begrenzt.',
        'Weitere Artikel behandeln Gehäuse und Abdichtung, Lüftungsmuster und Kiemen, Umschläge und Versteifungen gegen Beulen, Laserschneiden im Vergleich mit Stanzen und Wasserstrahlschneiden, Folgeverbundstanzen für größere Stückzahlen, den Schichtaufbau beim Pulverbeschichten und die Addition von Toleranzen über mehrere Biegungen.',
        'Der rote Faden: Diese Fragen klären, bevor die Abwicklung freigegeben wird, damit sich das Teil wie gezeichnet biegen lässt, zu seinen Gegenstücken passt und bei der Montage keine Nacharbeit braucht.',
      ],
    },
    'injection-molding': {
      name: 'Werkzeugbau und Spritzguss',
      service: 'Spritzguss',
      intro: [
        'Beim Spritzgießen wird geschmolzener Thermoplast in ein geschlossenes Werkzeug aus Stahl oder Aluminium gepresst, wo er abkühlt und als fertiges Teil ausgeworfen wird. Das Werkzeug ist die größte Investition, daher muss das Teil werkzeuggerecht konstruiert sein: gleichmäßige Wanddicken, Entformungsschrägen an Flächen parallel zur Öffnungsrichtung und eine sinnvolle Anschnittlage verhindern die meisten Einfallstellen, Verzug und sichtbare Fließlinien.',
        'Die Artikel behandeln Konstruktionsregeln für Rippen, Dome, Schnappverbindungen und Filmscharniere, das Entformen von Hinterschnitten und Innengewinden mit Schiebern, Schrägauswerfern, Ausschraubkernen oder Faltkernen sowie den Einfluss von Anschnittlage, Angusssystem und Kühlkanälen auf Teilequalität und Zykluszeit. Verglichen werden außerdem Prototypen- und Serienwerkzeuge, Zwei- und Dreiplattenwerkzeuge, Familienwerkzeuge, Umspritzen, Einlegeteile und Mehrkomponentenspritzguss.',
        'Werkstoffthemen runden das Bild ab: das Trocknen feuchteempfindlicher Kunststoffe wie Polycarbonat, PBT und Polyamid, Mahlgutanteile, glasfaserverstärkte Typen und ihr Verzug, Biokunststoffe, die Farbabstimmung zwischen Chargen sowie die Reinraum- und Rückverfolgbarkeitsanforderungen beim Spritzgießen für die Medizintechnik.',
        'Der rote Faden: Diese Fragen klären, bevor der Stahl bearbeitet wird, denn die Änderung eines fertigen Werkzeugs kostet ein Vielfaches dessen, was eine Änderung der Teilekonstruktion im CAD-Modell kostet.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Werkstoffe und Oberflächentechnik',
      service: 'Oberflächenveredelung',
      intro: [
        'Werkstoff und Oberflächenbehandlung werden oft spät gewählt, bestimmen aber Festigkeit, Gewicht, Korrosionsverhalten, Verschleiß und den Fertigungsaufwand. Der erste Schritt ist der Vergleich von Sorten anhand genormter Kennwerte wie Zugfestigkeit, Härte, Dichte und Wärmeleitfähigkeit. Der zweite ist die Prüfung, wie sich der Werkstoff zerspanen, umformen oder spritzen lässt und was eine Wärmebehandlung oder Beschichtung mit den Maßen macht.',
        'Die Artikel zu diesem Thema vergleichen gängige Konstruktionsmetalle und Kunststoffe, zum Beispiel Aluminium 6061-T6 und 7075-T6, Edelstahl 304 und 316L, Titan Grade 2 und Grade 5, Messing C360, Kupfer-Beryllium, POM, Polyamid, PEEK und UHMW-Polyethylen. Sie erklären Wärmebehandlungen wie Ausscheidungshärten, Nitrieren, Tiefkühlbehandlung und Spannungsarmglühen.',
        'Oberflächenbehandlungen erhalten die gleiche Aufmerksamkeit: Anodisieren Typ II und Typ III, Harteloxal und PTFE-imprägniertes Eloxal, Passivieren, chemisch Nickel, Verzinken und Zink-Nickel, Brünieren, chemische Konversionsschichten, Strahlen und Polieren. Jeder Artikel stellt die Zielkonflikte dar, nennt die maßgebliche Norm, sofern es eine gibt, und erklärt die Auswirkung auf Toleranzen und Fertigmaße.',
        'Der rote Faden ist eine vollständige Angabe auf der Zeichnung: Werkstoffsorte, Zustand, Oberflächenbehandlung und die zugrunde liegende Norm, damit sich das fertige Teil daran prüfen lässt.',
      ],
    },
  },
  fr: {
    'cnc-machining': {
      name: 'Stratégie d’usinage CNC',
      service: 'Usinage CNC',
      intro: [
        'L’usinage CNC enlève de la matière dans un bloc, une barre ou une plaque, soit avec des outils en rotation (fraisage), soit en faisant tourner la pièce contre un outil fixe (tournage). La course de la machine, la rigidité du montage et les outils qui entrent dans la géométrie limitent ce qui est réalisable. C’est pourquoi les choix faits en CAO, bien avant que la pièce n’arrive sur la machine, fixent une grande partie de son coût et de sa précision.',
        'Les articles de ce thème traitent des questions qui se posent avant la première passe : quand l’usinage cinq axes vaut la peine face à plusieurs montages trois axes, comment les rayons intérieurs découlent du diamètre de fraise, pourquoi les poches profondes et les parois minces provoquent des vibrations, et comment la profondeur de perçage, le type de filetage et les chanfreins modifient le temps d’usinage. Ils expliquent aussi comment spécifier les tolérances et la rugosité, car des limites plus serrées que la fonction ne l’exige ajoutent des passes de finition plus lentes et davantage de contrôle.',
        'D’autres articles portent sur le bridage et la stratégie de références pour les pièces à plusieurs montages, sur les procédés qui complètent le fraisage et le tournage, comme l’électroérosion à fil et par enfonçage, et sur les stratégies propres au titane, au magnésium, aux céramiques et à l’acier trempé, où l’usure des outils et la maîtrise de la chaleur changent l’approche.',
      ],
    },
    'casting': {
      name: 'Fonderie sous pression et fonderie des métaux',
      service: 'Tous les services de fabrication',
      intro: [
        'La fonderie produit des pièces proches de la cote finale en coulant ou en injectant du métal liquide dans un moule. La fonderie sous haute pression convient aux pièces minces en aluminium, zinc et magnésium produites en grande série. Le moulage au sable, à la cire perdue, en carapace et en coquille couvre les pièces plus grandes, les aciers et les fontes, ainsi que les petites séries. Chaque procédé a ses propres limites d’épaisseur de paroi, de dépouille, de tolérances atteignables, d’état de surface et de porosité interne.',
        'Ce thème explique comment concevoir des pièces moulées qui se remplissent entièrement et se solidifient sans défaut : parois uniformes, rayons généreux, nervures plutôt que masses épaisses, trous venus de fonderie de profondeur raisonnable et dépouilles adaptées au procédé. Il compare des alliages comme les aluminiums A380 et A356 ou les nuances de zinc Zamak, présente les tolérances réalistes des recommandations NADCA et traite du traitement thermique, de l’imprégnation sous vide des pièces poreuses, du contrôle par rayons X et tomographie, des dépôts galvaniques et de la peinture.',
        'D’autres articles abordent les attaques de coulée, les masselottes de débordement et la position du plan de joint, les cas où les faces fonctionnelles doivent être usinées après coulée et la manière de prévoir des références venues de fonderie, ainsi que le seuil de quantité à partir duquel la fonderie devient moins chère que l’usinage CNC.',
      ],
    },
    'sheet-metal': {
      name: 'Tôlerie et chaudronnerie',
      service: 'Tôlerie',
      intro: [
        'Les pièces de tôlerie partent de flans plats découpés au laser, au poinçon ou au jet d’eau, puis pliés, formés et assemblés. Comme chaque forme provient d’une tôle d’épaisseur constante, les règles de conception diffèrent de l’usinage : le rayon de pliage, la longueur développée et la distance des trous et des fentes à la ligne de pli décident si une pièce peut être formée sans fissure ni déformation.',
        'Ce thème explique comment calculer les développés avec le facteur K, comment dimensionner les dégagements de pliage et d’angle, comment le sens de laminage et l’état métallurgique influencent le rayon de pliage minimal, et comment compenser le retour élastique de l’acier inoxydable. Il compare les procédés d’assemblage comme le soudage par points, le soudage TIG, le clinchage, le rivetage et les écrous à sertir, et montre comment l’ordre de soudage limite la déformation des grands ensembles.',
        'D’autres articles traitent des boîtiers et de l’étanchéité, des motifs d’aération et des persiennes, des ourlets et des raidisseurs contre le voilement, de la découpe laser comparée au poinçonnage et au jet d’eau, de l’emboutissage sur outil progressif pour les grandes séries, de l’épaisseur du revêtement par poudre et de l’addition des tolérances sur plusieurs plis.',
        'Le fil conducteur : régler ces questions avant de diffuser le développé, afin que la pièce se plie comme dessinée, s’ajuste à ses pièces voisines et ne demande aucune reprise au montage.',
      ],
    },
    'injection-molding': {
      name: 'Outillage et moulage par injection',
      service: 'Moulage par injection',
      intro: [
        'Le moulage par injection pousse un thermoplastique fondu dans un moule fermé en acier ou en aluminium, où il refroidit avant d’être éjecté sous forme de pièce finie. Le moule représente l’investissement principal, la pièce doit donc être conçue pour l’outil : une épaisseur de paroi uniforme, de la dépouille sur les faces parallèles au sens d’ouverture et une position de seuil judicieuse évitent la plupart des retassures, des déformations et des lignes d’écoulement visibles.',
        'Les articles couvrent les règles de conception des nervures, des bossages, des clips et des charnières intégrées, le démoulage des contre-dépouilles et des filetages intérieurs par tiroirs, éjecteurs inclinés, noyaux dévissants ou rétractables, ainsi que l’effet de la position du seuil, des canaux d’alimentation et du refroidissement sur la qualité et le temps de cycle. Ils comparent aussi les moules prototypes et de série, les moules à deux et trois plaques, les moules famille, le surmoulage, le moulage d’inserts et l’injection multimatière.',
        'Les questions de matière complètent l’ensemble : le séchage des résines sensibles à l’humidité comme le polycarbonate, le PBT et le polyamide, les taux de rebroyé, les grades chargés de verre et leur déformation, les bioplastiques, la constance de teinte entre lots, ainsi que les exigences de salle blanche et de traçabilité du moulage médical.',
        'Le fil conducteur : régler ces questions avant d’usiner l’acier, car modifier un moule terminé coûte bien plus cher que modifier la conception de la pièce dans le modèle CAO.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Matériaux et ingénierie des surfaces',
      service: 'Finition de surface',
      intro: [
        'Le matériau et le traitement de surface sont souvent choisis tard, alors qu’ils déterminent la résistance, la masse, la tenue à la corrosion, l’usure et la facilité de fabrication. La première étape consiste à comparer les nuances selon leurs propriétés normalisées, comme la résistance à la traction, la dureté, la densité et la conductivité thermique. La seconde consiste à vérifier comment le matériau s’usine, se forme ou se moule, et ce qu’un traitement thermique ou un revêtement fait à ses dimensions.',
        'Les articles de ce thème comparent des métaux et plastiques techniques courants, par exemple l’aluminium 6061-T6 et 7075-T6, l’acier inoxydable 304 et 316L, le titane grades 2 et 5, le laiton C360, le cuivre-béryllium, le POM, le polyamide, le PEEK et le polyéthylène UHMW. Ils expliquent des traitements thermiques comme le durcissement par précipitation, la nitruration, le traitement cryogénique et la relaxation des contraintes.',
        'Les traitements de surface reçoivent la même attention : anodisation de type II et III, anodisation dure et imprégnée de PTFE, passivation, nickel chimique, zingage et zinc-nickel, brunissage, couches de conversion chimique, sablage et polissage. Chaque article expose les compromis, cite la norme applicable lorsqu’elle existe et explique l’effet sur les tolérances et les cotes finies.',
        'Le fil conducteur est une spécification complète sur le plan : nuance, état métallurgique, traitement de surface et norme de référence, afin que la pièce finie puisse être contrôlée par rapport à celle-ci.',
      ],
    },
  },
  es: {
    'cnc-machining': {
      name: 'Estrategia de mecanizado CNC',
      service: 'Mecanizado CNC',
      intro: [
        'El mecanizado CNC elimina material de un bloque, una barra o una placa macizos, ya sea con herramientas giratorias (fresado) o haciendo girar la pieza contra una herramienta fija (torneado). El alcance de la máquina, la rigidez de la sujeción y las herramientas que caben en la geometría limitan lo que es viable. Por eso las decisiones tomadas en el CAD, mucho antes de que la pieza llegue a la máquina, fijan gran parte de su coste y su precisión.',
        'Los artículos de este tema tratan las preguntas que surgen antes del primer corte: cuándo compensa el mecanizado en cinco ejes frente a varias sujeciones en tres ejes, cómo los radios interiores dependen del diámetro de la fresa, por qué las cajeras profundas y las paredes finas provocan vibraciones y cómo la profundidad de los taladros, el tipo de rosca y los chaflanes cambian el tiempo de mecanizado. También explican cómo especificar tolerancias y rugosidad, porque límites más estrechos de lo que exige la función añaden pasadas de acabado más lentas y más inspección.',
        'Otros artículos abordan la sujeción y la estrategia de referencias para piezas con varias sujeciones, procesos que complementan el fresado y el torneado, como la electroerosión por hilo y por penetración, y estrategias específicas para titanio, magnesio, cerámicas y acero templado, donde el desgaste de la herramienta y el control del calor cambian el enfoque.',
      ],
    },
    'casting': {
      name: 'Fundición inyectada y fundición de metales',
      service: 'Todos los servicios de fabricación',
      intro: [
        'La fundición produce piezas casi a medida final vertiendo o inyectando metal fundido en un molde. La fundición inyectada a alta presión es adecuada para piezas de pared delgada de aluminio, zinc y magnesio en grandes cantidades. La fundición en arena, a la cera perdida, en cáscara y en coquilla cubre piezas mayores, aceros y fundiciones de hierro, así como series más cortas. Cada proceso tiene sus propios límites de espesor de pared, ángulo de desmoldeo, tolerancias alcanzables, acabado superficial y porosidad interna.',
        'Este tema explica cómo diseñar piezas fundidas que se llenen por completo y solidifiquen sin defectos: paredes uniformes, radios generosos, nervios en lugar de secciones gruesas, agujeros con macho de profundidad razonable y ángulos de desmoldeo adecuados al proceso. Compara aleaciones como el aluminio A380 y A356 o los grados de zinc Zamak, comenta las tolerancias realistas de las directrices NADCA y trata el tratamiento térmico, la impregnación al vacío de piezas porosas, la inspección por rayos X y tomografía, los recubrimientos galvánicos y la pintura.',
        'Otros artículos analizan los sistemas de colada, los rebosaderos y la posición de la línea de partición, cuándo hay que mecanizar las caras funcionales después de fundir y cómo prever referencias fundidas para ello, y a partir de qué cantidad la fundición resulta más económica que el mecanizado CNC.',
      ],
    },
    'sheet-metal': {
      name: 'Chapa metálica y calderería',
      service: 'Chapa metálica',
      intro: [
        'Las piezas de chapa parten de recortes planos cortados por láser, punzonado o chorro de agua, que después se doblan, se conforman y se unen. Como cada detalle sale de una chapa de espesor constante, las reglas de diseño difieren de las del mecanizado: el radio de plegado, la compensación de plegado y la distancia de agujeros y ranuras a la línea de pliegue deciden si una pieza puede conformarse sin grietas ni deformaciones.',
        'Este tema explica cómo calcular desarrollos con el factor K, cómo dimensionar las descargas de plegado y de esquina, cómo la dirección de laminación y el estado del material influyen en el radio mínimo de plegado y cómo compensar la recuperación elástica del acero inoxidable. Compara métodos de unión como la soldadura por puntos, la soldadura TIG, el clinchado, el remachado y las tuercas autoclinchables, y muestra cómo una secuencia de soldadura planificada controla la deformación de los conjuntos grandes.',
        'Otros artículos tratan las envolventes y su estanqueidad, los patrones de ventilación y las rejillas, los dobladillos y los refuerzos contra el abombamiento, el corte por láser frente al punzonado y al chorro de agua, la estampación con matriz progresiva para volúmenes altos, el espesor del recubrimiento en polvo y cómo se suman las tolerancias a lo largo de varios pliegues.',
        'El hilo conductor es resolver estas cuestiones antes de liberar el desarrollo, para que la pieza se doble como está dibujada, encaje con las piezas contiguas y no necesite retoques en el montaje.',
      ],
    },
    'injection-molding': {
      name: 'Utillaje y moldeo por inyección',
      service: 'Moldeo por inyección',
      intro: [
        'El moldeo por inyección introduce termoplástico fundido en un molde cerrado de acero o aluminio, donde se enfría y se expulsa como pieza terminada. El molde es la inversión principal, así que la pieza debe diseñarse para el utillaje: un espesor de pared uniforme, ángulos de desmoldeo en las caras paralelas a la apertura del molde y una buena posición del punto de inyección evitan la mayoría de rechupes, alabeos y líneas de flujo visibles.',
        'Los artículos cubren las reglas de diseño de nervios, torretas, uniones a presión y bisagras integradas, cómo se desmoldean las contrasalidas y las roscas interiores con correderas, expulsores inclinados, machos desenroscables o colapsables, y cómo la posición de la entrada, los canales de alimentación y la refrigeración influyen en la calidad y el tiempo de ciclo. También comparan moldes prototipo y de serie, moldes de dos y tres placas, moldes familia, sobremoldeo, moldeo con insertos y moldeo multicomponente.',
        'Los temas de material completan el panorama: el secado de resinas sensibles a la humedad como el policarbonato, el PBT y la poliamida, las proporciones de material remolido, los grados con fibra de vidrio y su alabeo, los bioplásticos, la igualación de color entre lotes y los requisitos de sala blanca y trazabilidad del moldeo para uso médico.',
        'El hilo conductor es resolver estas cuestiones antes de mecanizar el acero, porque modificar un molde terminado cuesta mucho más que cambiar el diseño de la pieza en el modelo CAD.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materiales e ingeniería de superficies',
      service: 'Acabado superficial',
      intro: [
        'El material y el tratamiento superficial suelen elegirse tarde, aunque determinan la resistencia, el peso, el comportamiento frente a la corrosión, el desgaste y la facilidad de fabricación. El primer paso es comparar los grados por sus propiedades normalizadas, como la resistencia a la tracción, la dureza, la densidad y la conductividad térmica. El segundo es comprobar cómo se mecaniza, conforma o moldea el material y qué efecto tiene un tratamiento térmico o un recubrimiento sobre sus dimensiones.',
        'Los artículos de este tema comparan metales y plásticos técnicos habituales, por ejemplo el aluminio 6061-T6 y 7075-T6, el acero inoxidable 304 y 316L, el titanio grado 2 y grado 5, el latón C360, el cobre al berilio, el POM, la poliamida, el PEEK y el polietileno UHMW. Explican tratamientos térmicos como el endurecimiento por precipitación, la nitruración, el tratamiento criogénico y el alivio de tensiones.',
        'Los tratamientos superficiales reciben la misma atención: anodizado tipo II y tipo III, anodizado duro e impregnado con PTFE, pasivado, níquel químico, cincado y zinc-níquel, pavonado, recubrimientos de conversión química, granallado y pulido. Cada artículo expone las ventajas e inconvenientes, cita la norma aplicable cuando existe y explica el efecto sobre las tolerancias y las cotas finales.',
        'El hilo conductor es una especificación completa en el plano: grado del material, estado, tratamiento superficial y la norma de referencia, para que la pieza terminada pueda comprobarse frente a ella.',
      ],
    },
  },
  it: {
    'cnc-machining': {
      name: 'Strategia di lavorazione CNC',
      service: 'Lavorazione CNC',
      intro: [
        'La lavorazione CNC asporta materiale da un blocco, una barra o una piastra pieni, con utensili rotanti (fresatura) oppure facendo ruotare il pezzo contro un utensile fisso (tornitura). La corsa della macchina, la rigidità del piazzamento e gli utensili che entrano nella geometria limitano ciò che è realizzabile. Per questo le scelte fatte nel CAD, molto prima che il pezzo arrivi in macchina, determinano gran parte del suo costo e della sua precisione.',
        'Gli articoli di questo argomento trattano le domande che si pongono prima del primo taglio: quando conviene la lavorazione a cinque assi rispetto a più piazzamenti a tre assi, come i raggi interni dipendono dal diametro della fresa, perché tasche profonde e pareti sottili causano vibrazioni e come profondità dei fori, tipo di filettatura e smussi cambiano il tempo di lavorazione. Spiegano anche come indicare tolleranze e rugosità, perché limiti più stretti di quanto richiede la funzione aggiungono passate di finitura più lente e più controlli.',
        'Altri articoli riguardano il bloccaggio e la strategia dei riferimenti per i pezzi con più piazzamenti, i processi che completano fresatura e tornitura, come l’elettroerosione a filo e a tuffo, e le strategie specifiche per titanio, magnesio, ceramiche e acciaio temprato, dove usura degli utensili e controllo del calore cambiano l’approccio.',
        'Il filo conduttore è risolvere queste questioni nel modello CAD prima di rilasciare il disegno, finché una modifica costa poco, così che il pezzo sia più facile da bloccare, più rapido da lavorare e più semplice da controllare.',
      ],
    },
    'casting': {
      name: 'Pressofusione e fonderia dei metalli',
      service: 'Tutti i servizi di produzione',
      intro: [
        'La fonderia produce pezzi vicini alla forma finale colando o iniettando metallo fuso in uno stampo. La pressofusione ad alta pressione è adatta a pezzi a parete sottile in alluminio, zinco e magnesio in grandi quantità. La fusione in sabbia, a cera persa, in guscio e in conchiglia copre pezzi più grandi, acciai e ghise, oltre a lotti più piccoli. Ogni processo ha i propri limiti di spessore di parete, sformo, tolleranze ottenibili, finitura superficiale e porosità interna.',
        'Questo argomento spiega come progettare getti che si riempiano completamente e solidifichino senza difetti: pareti uniformi, raggi generosi, nervature al posto di sezioni spesse, fori da anima di profondità ragionevole e angoli di sformo adatti al processo. Confronta leghe come l’alluminio A380 e A356 o le leghe di zinco Zamak, illustra le tolleranze realistiche delle linee guida NADCA e tratta trattamento termico, impregnazione sottovuoto dei getti porosi, controllo a raggi X e tomografia, rivestimenti galvanici e verniciatura.',
        'Altri articoli esaminano il sistema di colata, i pozzetti di troppopieno e la posizione della linea di divisione, quando le superfici funzionali devono essere lavorate dopo la fusione e come prevedere riferimenti di fusione per farlo, e a partire da quale quantità la fusione diventa più conveniente della lavorazione CNC.',
        'Il filo conduttore è risolvere queste questioni prima di realizzare il modello o lo stampo, perché modificare un’attrezzatura di fonderia finita è lento e costoso, mentre una modifica nel modello CAD non costa quasi nulla.',
      ],
    },
    'sheet-metal': {
      name: 'Lamiera e carpenteria',
      service: 'Lavorazione lamiera',
      intro: [
        'I pezzi in lamiera nascono da sviluppi piani tagliati al laser, per punzonatura o a getto d’acqua, poi piegati, formati e assemblati. Poiché ogni dettaglio deriva da una lamiera di spessore costante, le regole di progettazione sono diverse da quelle della lavorazione meccanica: il raggio di piega, la compensazione di piega e la distanza di fori e asole dalla linea di piega decidono se un pezzo può essere formato senza cricche o deformazioni.',
        'Questo argomento spiega come calcolare gli sviluppi con il fattore K, come dimensionare gli scarichi di piega e d’angolo, come la direzione di laminazione e lo stato del materiale influenzano il raggio minimo di piega e come compensare il ritorno elastico dell’acciaio inossidabile. Confronta metodi di giunzione come saldatura a punti, saldatura TIG, clinciatura, rivettatura e inserti autoaggancianti, e mostra come una sequenza di saldatura pianificata tiene sotto controllo la deformazione dei grandi assiemi.',
        'Altri articoli trattano involucri e tenuta, schemi di ventilazione e feritoie, orlature e irrigidimenti contro l’imbarcamento, taglio laser a confronto con punzonatura e getto d’acqua, tranciatura con stampo progressivo per volumi elevati, lo spessore della verniciatura a polvere e come le tolleranze si sommano su più pieghe.',
        'Il filo conduttore è risolvere queste questioni prima di rilasciare lo sviluppo, così che il pezzo si pieghi come disegnato, si accoppi con i pezzi vicini e non richieda ritocchi in montaggio.',
      ],
    },
    'injection-molding': {
      name: 'Stampi e stampaggio a iniezione',
      service: 'Stampaggio a iniezione',
      intro: [
        'Lo stampaggio a iniezione spinge un termoplastico fuso in uno stampo chiuso in acciaio o alluminio, dove si raffredda e viene estratto come pezzo finito. Lo stampo è l’investimento principale, quindi il pezzo va progettato per l’attrezzatura: spessore di parete uniforme, sformo sulle facce parallele alla direzione di apertura e una posizione sensata del punto di iniezione evitano la maggior parte di risucchi, deformazioni e linee di flusso visibili.',
        'Gli articoli trattano le regole di progettazione di nervature, borchie, incastri a scatto e cerniere integrali, come si sformano sottosquadri e filettature interne con carrelli, estrattori inclinati, anime svitanti o collassabili, e come posizione dell’attacco, canali di alimentazione e raffreddamento influenzano qualità e tempo ciclo. Confrontano inoltre stampi prototipo e di serie, stampi a due e tre piastre, stampi famiglia, sovrastampaggio, stampaggio con inserti e stampaggio multimateriale.',
        'I temi legati ai materiali completano il quadro: l’essiccazione delle resine sensibili all’umidità come policarbonato, PBT e poliammide, le percentuali di macinato, i gradi caricati vetro e la loro deformazione, le bioplastiche, la corrispondenza del colore tra lotti e i requisiti di camera bianca e tracciabilità dello stampaggio per uso medicale.',
        'Il filo conduttore è risolvere queste questioni prima di lavorare l’acciaio, perché modificare uno stampo finito costa molto più che cambiare il progetto del pezzo nel modello CAD.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materiali e ingegneria delle superfici',
      service: 'Finitura superficiale',
      intro: [
        'Materiale e trattamento superficiale vengono spesso scelti tardi, eppure determinano resistenza, peso, comportamento alla corrosione, usura e facilità di produzione. Il primo passo è confrontare le leghe in base alle proprietà normalizzate, come resistenza a trazione, durezza, densità e conducibilità termica. Il secondo è verificare come il materiale si lavora, si forma o si stampa e che cosa un trattamento termico o un rivestimento fa alle sue dimensioni.',
        'Gli articoli di questo argomento confrontano metalli e plastiche tecniche di uso comune, per esempio alluminio 6061-T6 e 7075-T6, acciaio inossidabile 304 e 316L, titanio grado 2 e grado 5, ottone C360, rame-berillio, POM, poliammide, PEEK e polietilene UHMW. Spiegano trattamenti termici come indurimento per precipitazione, nitrurazione, trattamento criogenico e distensione.',
        'I trattamenti superficiali ricevono la stessa attenzione: anodizzazione di tipo II e III, anodizzazione dura e impregnata di PTFE, passivazione, nichel chimico, zincatura e zinco-nichel, brunitura, rivestimenti di conversione chimica, sabbiatura e lucidatura. Ogni articolo espone i compromessi, cita la norma di riferimento quando esiste e spiega l’effetto su tolleranze e quote finite.',
        'Il filo conduttore è una specifica completa sul disegno: designazione del materiale, stato, trattamento superficiale e norma di riferimento, così che il pezzo finito possa essere verificato rispetto a essa.',
      ],
    },
  },
  nl: {
    'cnc-machining': {
      name: 'CNC-bewerkingsstrategie',
      service: 'CNC-bewerking',
      intro: [
        'Bij CNC-bewerking wordt materiaal weggenomen uit een massief blok, staaf of plaat, met roterende gereedschappen (frezen) of door het werkstuk tegen een vaststaand gereedschap te laten draaien (draaien). Het bereik van de machine, de stijfheid van de opspanning en de gereedschappen die in de geometrie passen, begrenzen wat haalbaar is. Daarom bepalen keuzes in het CAD-model, lang voordat een onderdeel op de machine komt, een groot deel van de kosten en de nauwkeurigheid.',
        'De artikelen in dit onderwerp behandelen de vragen die vóór de eerste snede spelen: wanneer vijfassig bewerken loont tegenover meerdere drieassige opspanningen, hoe inwendige hoekradii volgen uit de freesdiameter, waarom diepe kamers en dunne wanden tot trillingen leiden en hoe boordiepte, schroefdraadtype en kantbreuken de bewerkingstijd veranderen. Ze leggen ook uit hoe toleranties en oppervlakteruwheid worden voorgeschreven, want nauwere grenzen dan de functie vraagt betekenen langzamere nabewerkingsgangen en meer controle.',
        'Andere artikelen gaan over opspanning en referentiestrategie voor onderdelen met meerdere opspanningen, over processen die frezen en draaien aanvullen, zoals draadvonken en zinkvonken, en over materiaalspecifieke strategieën voor titanium, magnesium, keramiek en gehard staal, waar gereedschapsslijtage en warmtebeheersing de aanpak bepalen.',
        'De rode draad: deze vragen in het CAD-model beantwoorden voordat een tekening wordt vrijgegeven, zolang een wijziging nog weinig kost, zodat het onderdeel makkelijker op te spannen, sneller te bewerken en eenvoudiger te controleren is.',
      ],
    },
    'casting': {
      name: 'Spuitgieten van metaal en metaalgieten',
      service: 'Alle productiediensten',
      intro: [
        'Bij metaalgieten ontstaan onderdelen die dicht bij de eindvorm liggen, doordat vloeibaar metaal in een mal wordt gegoten of geïnjecteerd. Hogedrukgieten is geschikt voor dunwandige onderdelen van aluminium, zink en magnesium in grotere aantallen. Zandgieten, verloren-wasgieten, schaalvormgieten en kokillegieten dekken grotere onderdelen, staal en gietijzer en kleinere series. Elk proces heeft eigen grenzen voor wanddikte, lossing, haalbare toleranties, oppervlakteafwerking en inwendige porositeit.',
        'Dit onderwerp legt uit hoe je gietstukken ontwerpt die volledig vullen en zonder fouten stollen: gelijkmatige wanden, ruime radii, ribben in plaats van dikke secties, meegegoten gaten van redelijke diepte en lossingshoeken die bij het proces passen. Het vergelijkt legeringen zoals aluminium A380 en A356 of de Zamak-zinksoorten, bespreekt de realistische toleranties uit de NADCA-richtlijnen en behandelt warmtebehandeling, vacuümimpregnering van poreuze gietstukken, röntgen- en CT-inspectie, galvaniseren en lakken.',
        'Andere artikelen kijken naar aanspuitsystemen, overlopen en de ligging van de deellijn, naar wanneer functievlakken na het gieten moeten worden nabewerkt en hoe je daarvoor meegegoten referentievlakken voorziet, en naar het aantal waarbij gieten goedkoper wordt dan CNC-bewerking.',
        'De rode draad: deze vragen beantwoorden voordat het model of de matrijs wordt gemaakt, want een wijziging aan een afgewerkt gietgereedschap is traag en duur, terwijl een wijziging in het CAD-model bijna niets kost.',
      ],
    },
    'sheet-metal': {
      name: 'Plaatwerk en constructie',
      service: 'Plaatbewerking',
      intro: [
        'Plaatwerkdelen beginnen als vlakke uitslagen die met laser, pons of waterstraal worden gesneden en daarna gezet, omgevormd en verbonden. Omdat elk kenmerk uit plaat van constante dikte ontstaat, gelden andere ontwerpregels dan bij verspanen: de zetradius, de zettoeslag en de afstand van gaten en sleuven tot de zetlijn bepalen of een onderdeel zonder scheuren of vervorming kan worden gevormd.',
        'Dit onderwerp legt uit hoe je uitslagen berekent met de K-factor, hoe je zet- en hoekuitsparingen dimensioneert, hoe walsrichting en materiaaltoestand de kleinste zetradius beïnvloeden en hoe je terugvering bij roestvast staal compenseert. Het vergelijkt verbindingsmethoden zoals puntlassen, TIG-lassen, clinchen, klinken en inpersmoeren, en laat zien hoe een geplande lasvolgorde de vervorming van grote samenstellingen beperkt.',
        'Verdere artikelen behandelen behuizingen en afdichting, ventilatiepatronen en kieuwen, omzettingen en verstevigingen tegen deuken, lasersnijden vergeleken met ponsen en waterstraalsnijden, stansen met volgsnijgereedschap voor grotere aantallen, de laagopbouw bij poedercoaten en hoe toleranties zich over meerdere zettingen optellen.',
        'De rode draad: deze vragen beantwoorden voordat de uitslag wordt vrijgegeven, zodat het onderdeel zet zoals getekend, op de aansluitende delen past en bij de montage geen nawerk vraagt.',
      ],
    },
    'injection-molding': {
      name: 'Matrijzenbouw en spuitgieten',
      service: 'Spuitgieten',
      intro: [
        'Bij spuitgieten wordt gesmolten thermoplast in een gesloten matrijs van staal of aluminium geperst, waar het afkoelt en als afgewerkt onderdeel wordt uitgestoten. De matrijs is de grootste investering, dus het onderdeel moet matrijsgericht worden ontworpen: een gelijkmatige wanddikte, lossing op vlakken evenwijdig aan de openingsrichting en een doordachte aanspuitpositie voorkomen de meeste invalplekken, kromtrekken en zichtbare vloeilijnen.',
        'De artikelen behandelen ontwerpregels voor ribben, bossen, snapverbindingen en filmscharnieren, hoe ondersnijdingen en inwendige schroefdraad worden gelost met schuiven, schuine uitstoters, uitdraaikernen of inklapbare kernen, en hoe aanspuitpositie, verdeelkanalen en koelkanalen de kwaliteit en cyclustijd beïnvloeden. Ze vergelijken ook prototype- en productiematrijzen, twee- en drieplatenmatrijzen, familiematrijzen, overmolding, insert molding en meercomponentenspuitgieten.',
        'Materiaalonderwerpen maken het beeld compleet: het drogen van vochtgevoelige kunststoffen zoals polycarbonaat, PBT en polyamide, maalgoedpercentages, glasgevulde typen en hun kromtrekken, bioplastics, kleurafstemming tussen batches en de cleanroom- en traceerbaarheidseisen van spuitgieten voor medische toepassingen.',
        'De rode draad: deze vragen beantwoorden voordat het staal wordt bewerkt, want een afgewerkte matrijs aanpassen kost veel meer dan het ontwerp van het onderdeel in het CAD-model wijzigen.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materialen en oppervlaktetechniek',
      service: 'Oppervlakteafwerking',
      intro: [
        'Materiaal en oppervlaktebehandeling worden vaak laat gekozen, terwijl ze sterkte, gewicht, corrosiegedrag, slijtage en maakbaarheid bepalen. De eerste stap is het vergelijken van kwaliteiten op genormeerde eigenschappen zoals treksterkte, hardheid, dichtheid en warmtegeleiding. De tweede is nagaan hoe het materiaal zich laat verspanen, vormen of spuitgieten en wat een warmtebehandeling of coating met de maten doet.',
        'De artikelen in dit onderwerp vergelijken gangbare constructiemetalen en kunststoffen, bijvoorbeeld aluminium 6061-T6 en 7075-T6, roestvast staal 304 en 316L, titanium grade 2 en grade 5, messing C360, berylliumkoper, POM, polyamide, PEEK en UHMW-polyetheen. Ze leggen warmtebehandelingen uit zoals precipitatieharden, nitreren, cryogene behandeling en spanningsarmgloeien.',
        'Oppervlaktebehandelingen krijgen dezelfde aandacht: anodiseren type II en type III, hardanodiseren en PTFE-geïmpregneerd anodiseren, passiveren, chemisch nikkel, verzinken en zink-nikkel, zwartoxideren, chemische conversielagen, stralen en polijsten. Elk artikel zet de afwegingen op een rij, noemt de geldende norm als die er is en legt het effect op toleranties en eindmaten uit.',
        'De rode draad is een volledige specificatie op de tekening: materiaalkwaliteit, toestand, oppervlaktebehandeling en de norm waarnaar verwezen wordt, zodat het afgewerkte onderdeel daaraan kan worden getoetst.',
      ],
    },
  },
  pl: {
    'cnc-machining': {
      name: 'Strategia obróbki CNC',
      service: 'Obróbka CNC',
      intro: [
        'Obróbka CNC usuwa materiał z litego bloku, pręta lub płyty, albo obracającymi się narzędziami (frezowanie), albo przez obracanie przedmiotu względem nieruchomego narzędzia (toczenie). Zasięg maszyny, sztywność zamocowania i narzędzia, które mieszczą się w geometrii, ograniczają to, co jest wykonalne. Dlatego decyzje podjęte w CAD, na długo przed trafieniem części na maszynę, przesądzają o dużej części jej kosztu i dokładności.',
        'Artykuły w tym temacie omawiają pytania, które pojawiają się przed pierwszym skrawaniem: kiedy obróbka pięcioosiowa opłaca się bardziej niż kilka zamocowań trzyosiowych, jak promienie naroży wewnętrznych wynikają ze średnicy frezu, dlaczego głębokie kieszenie i cienkie ścianki powodują drgania oraz jak głębokość otworów, rodzaj gwintu i fazowanie krawędzi zmieniają czas obróbki. Wyjaśniają też, jak określać tolerancje i chropowatość, ponieważ granice ciaśniejsze, niż wymaga funkcja, oznaczają wolniejsze przejścia wykańczające i więcej kontroli.',
        'Kolejne artykuły dotyczą mocowania i strategii baz dla części wymagających kilku zamocowań, procesów uzupełniających frezowanie i toczenie, takich jak elektrodrążenie drutowe i wgłębne, oraz strategii dla tytanu, magnezu, ceramiki i stali hartowanej, w których zużycie narzędzi i kontrola ciepła zmieniają podejście.',
        'Wspólny mianownik to rozstrzygnięcie tych kwestii w modelu CAD przed zwolnieniem rysunku, póki zmiana kosztuje niewiele, tak aby część była łatwiejsza do zamocowania, szybsza w obróbce i prostsza w kontroli.',
      ],
    },
    'casting': {
      name: 'Odlewanie ciśnieniowe i odlewnictwo metali',
      service: 'Wszystkie usługi produkcyjne',
      intro: [
        'Odlewnictwo wytwarza części o kształcie zbliżonym do końcowego przez wlewanie lub wtryskiwanie ciekłego metalu do formy. Odlewanie wysokociśnieniowe nadaje się do cienkościennych części z aluminium, cynku i magnezu w większych ilościach. Odlewanie w piasku, metodą traconego wosku, w formach skorupowych i w kokilach obejmuje większe części, stale i żeliwa oraz mniejsze serie. Każdy proces ma własne ograniczenia grubości ścianek, pochyleń odlewniczych, osiągalnych tolerancji, jakości powierzchni i porowatości wewnętrznej.',
        'Ten temat wyjaśnia, jak projektować odlewy, które całkowicie się wypełniają i krzepną bez wad: równomierne ścianki, duże promienie, żebra zamiast grubych przekrojów, otwory wykonywane rdzeniem o rozsądnej głębokości i pochylenia dobrane do procesu. Porównuje stopy, takie jak aluminium A380 i A356 czy gatunki cynku Zamak, omawia realistyczne tolerancje z wytycznych NADCA oraz obróbkę cieplną, impregnację próżniową porowatych odlewów, kontrolę rentgenowską i tomograficzną, powłoki galwaniczne i malowanie.',
        'Inne artykuły dotyczą układów wlewowych, przelewów i położenia linii podziału, tego, kiedy powierzchnie funkcjonalne trzeba obrobić po odlaniu i jak zaprojektować do tego bazy odlewnicze, a także ilości, od której odlewanie staje się tańsze niż obróbka CNC.',
        'Wspólny mianownik to rozstrzygnięcie tych kwestii przed wykonaniem modelu lub formy, ponieważ zmiana gotowego oprzyrządowania odlewniczego jest powolna i kosztowna, a zmiana w modelu CAD nie kosztuje prawie nic.',
      ],
    },
    'sheet-metal': {
      name: 'Blacharstwo i konstrukcje spawane',
      service: 'Obróbka blachy',
      intro: [
        'Części z blachy powstają z płaskich wykrojów ciętych laserem, wykrawanych lub ciętych strumieniem wody, a następnie giętych, kształtowanych i łączonych. Ponieważ każdy element powstaje z arkusza o stałej grubości, zasady projektowania różnią się od obróbki skrawaniem: promień gięcia, naddatek na gięcie i odległość otworów oraz szczelin od linii gięcia decydują, czy część da się uformować bez pęknięć i odkształceń.',
        'Ten temat wyjaśnia, jak obliczać rozwinięcia za pomocą współczynnika K, jak wymiarować wycięcia odciążające przy gięciu i w narożach, jak kierunek walcowania i stan materiału wpływają na minimalny promień gięcia oraz jak kompensować sprężynowanie stali nierdzewnej. Porównuje metody łączenia, takie jak zgrzewanie punktowe, spawanie TIG, przetłaczanie, nitowanie i elementy wciskane, oraz pokazuje, jak zaplanowana kolejność spawania ogranicza odkształcenia dużych zespołów.',
        'Kolejne artykuły omawiają obudowy i uszczelnienia, wzory otworów wentylacyjnych i żaluzje, zawinięcia krawędzi i przetłoczenia usztywniające, cięcie laserowe w porównaniu z wykrawaniem i cięciem wodą, tłoczenie w wykrojnikach wielotaktowych przy większych seriach, grubość powłoki proszkowej oraz sumowanie się tolerancji przy wielu gięciach.',
        'Wspólny mianownik to rozstrzygnięcie tych kwestii przed zwolnieniem rozwinięcia, tak aby część gięła się zgodnie z rysunkiem, pasowała do części współpracujących i nie wymagała poprawek przy montażu.',
      ],
    },
    'injection-molding': {
      name: 'Oprzyrządowanie i formowanie wtryskowe',
      service: 'Formowanie wtryskowe',
      intro: [
        'Formowanie wtryskowe wtłacza stopione tworzywo termoplastyczne do zamkniętej formy ze stali lub aluminium, gdzie stygnie i jest wypychane jako gotowa część. Forma jest główną inwestycją, dlatego część trzeba zaprojektować pod narzędzie: równomierna grubość ścianek, pochylenia na powierzchniach równoległych do kierunku otwierania formy i rozsądne położenie przewężki zapobiegają większości zapadnięć, odkształceń i widocznych linii płynięcia.',
        'Artykuły obejmują zasady projektowania żeber, tulei, połączeń zatrzaskowych i zawiasów foliowych, sposoby wyjmowania podcięć i gwintów wewnętrznych za pomocą suwaków, wypychaczy skośnych, rdzeni wykręcanych lub składanych, a także wpływ położenia wlewu, układu kanałów i chłodzenia na jakość części i czas cyklu. Porównują też formy prototypowe i seryjne, formy dwu- i trzypłytowe, formy rodzinne, wtrysk na element, zatapianie wkładek i wtrysk wielokomponentowy.',
        'Tematy materiałowe dopełniają obraz: suszenie tworzyw wrażliwych na wilgoć, takich jak poliwęglan, PBT i poliamid, udział przemiału, gatunki z włóknem szklanym i ich odkształcenia, biotworzywa, dopasowanie koloru między partiami oraz wymagania dotyczące clean roomu i identyfikowalności przy formowaniu wyrobów medycznych.',
        'Wspólny mianownik to rozstrzygnięcie tych kwestii przed obróbką stali, ponieważ zmiana gotowej formy kosztuje znacznie więcej niż zmiana konstrukcji części w modelu CAD.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materiały i inżynieria powierzchni',
      service: 'Wykończenie powierzchni',
      intro: [
        'Materiał i obróbkę powierzchni często wybiera się późno, choć decydują o wytrzymałości, masie, odporności na korozję, zużyciu i łatwości wykonania części. Pierwszym krokiem jest porównanie gatunków według znormalizowanych właściwości, takich jak wytrzymałość na rozciąganie, twardość, gęstość i przewodność cieplna. Drugim jest sprawdzenie, jak materiał zachowuje się przy skrawaniu, kształtowaniu lub wtrysku i co obróbka cieplna lub powłoka zmienia w jego wymiarach.',
        'Artykuły w tym temacie porównują popularne metale i tworzywa konstrukcyjne, na przykład aluminium 6061-T6 i 7075-T6, stal nierdzewną 304 i 316L, tytan grade 2 i grade 5, mosiądz C360, miedź berylową, POM, poliamid, PEEK i polietylen UHMW. Wyjaśniają obróbki cieplne, takie jak utwardzanie wydzieleniowe, azotowanie, obróbka kriogeniczna i wyżarzanie odprężające.',
        'Obróbka powierzchni otrzymuje tyle samo uwagi: anodowanie typu II i typu III, anodowanie twarde i impregnowane PTFE, pasywacja, niklowanie chemiczne, cynkowanie i powłoki cynkowo-niklowe, czernienie, chemiczne powłoki konwersyjne, piaskowanie i polerowanie. Każdy artykuł przedstawia kompromisy, podaje właściwą normę, jeśli istnieje, i wyjaśnia wpływ na tolerancje oraz wymiary gotowej części.',
        'Wspólny mianownik to pełna specyfikacja na rysunku: gatunek materiału, stan, obróbka powierzchni i norma odniesienia, tak aby gotową część można było z nią porównać.',
      ],
    },
  },
  pt: {
    'cnc-machining': {
      name: 'Estratégia de maquinação CNC',
      service: 'Maquinação CNC',
      intro: [
        'A maquinação CNC remove material de um bloco, barra ou chapa maciços, com ferramentas rotativas (fresagem) ou fazendo rodar a peça contra uma ferramenta fixa (torneamento). O alcance da máquina, a rigidez da fixação e as ferramentas que cabem na geometria limitam o que é viável. É por isso que as decisões tomadas no CAD, muito antes de a peça chegar à máquina, definem grande parte do seu custo e da sua precisão.',
        'Os artigos deste tema tratam as questões que surgem antes do primeiro corte: quando a maquinação em cinco eixos compensa face a várias fixações em três eixos, como os raios interiores resultam do diâmetro da fresa, porque é que caixas profundas e paredes finas provocam vibração e como a profundidade dos furos, o tipo de rosca e os chanfros alteram o tempo de maquinação. Explicam também como especificar tolerâncias e rugosidade, porque limites mais apertados do que a função exige acrescentam passagens de acabamento mais lentas e mais inspeção.',
        'Outros artigos abordam a fixação e a estratégia de referências para peças com várias fixações, os processos que complementam a fresagem e o torneamento, como a eletroerosão por fio e por penetração, e as estratégias específicas para titânio, magnésio, cerâmicas e aço temperado, em que o desgaste da ferramenta e o controlo do calor mudam a abordagem.',
      ],
    },
    'casting': {
      name: 'Fundição injetada e fundição de metais',
      service: 'Todos os serviços de fabrico',
      intro: [
        'A fundição produz peças próximas da forma final vazando ou injetando metal fundido num molde. A fundição injetada a alta pressão adequa-se a peças de parede fina em alumínio, zinco e magnésio em grandes quantidades. A fundição em areia, por cera perdida, em casca e em coquilha abrange peças maiores, aços e ferros fundidos, bem como séries mais pequenas. Cada processo tem limites próprios de espessura de parede, saída de molde, tolerâncias alcançáveis, acabamento superficial e porosidade interna.',
        'Este tema explica como projetar peças fundidas que enchem por completo e solidificam sem defeitos: paredes uniformes, raios generosos, nervuras em vez de secções espessas, furos com macho de profundidade razoável e ângulos de saída adequados ao processo. Compara ligas como o alumínio A380 e A356 ou as ligas de zinco Zamak, apresenta as tolerâncias realistas das diretrizes NADCA e aborda o tratamento térmico, a impregnação a vácuo de peças porosas, a inspeção por raios X e tomografia, os revestimentos galvânicos e a pintura.',
        'Outros artigos analisam os sistemas de enchimento, os poços de transbordo e a posição da linha de partição, quando é necessário maquinar as faces funcionais depois da fundição e como prever referências fundidas para isso, e a partir de que quantidade a fundição se torna mais económica do que a maquinação CNC.',
      ],
    },
    'sheet-metal': {
      name: 'Chapa metálica e serralharia',
      service: 'Chapa metálica',
      intro: [
        'As peças de chapa começam como planificações cortadas a laser, por puncionagem ou por jato de água, que depois são quinadas, conformadas e unidas. Como cada pormenor nasce de uma chapa de espessura constante, as regras de projeto diferem das da maquinação: o raio de quinagem, a compensação de quinagem e a distância de furos e rasgos à linha de dobra decidem se uma peça pode ser conformada sem fissuras nem deformação.',
        'Este tema explica como calcular planificações com o fator K, como dimensionar os alívios de quinagem e de canto, como a direção de laminagem e o estado do material influenciam o raio mínimo de quinagem e como compensar o retorno elástico do aço inoxidável. Compara métodos de união como a soldadura por pontos, a soldadura TIG, o clinching, a rebitagem e as porcas autocravantes, e mostra como uma sequência de soldadura planeada controla a deformação de grandes conjuntos.',
        'Outros artigos tratam caixas e vedação, padrões de ventilação e grelhas, bainhas e reforços contra o empeno, o corte a laser comparado com a puncionagem e o jato de água, a estampagem em ferramenta progressiva para volumes elevados, a espessura da pintura a pó e a forma como as tolerâncias se somam ao longo de várias dobras.',
        'O fio condutor é resolver estas questões antes de libertar a planificação, para que a peça dobre como desenhada, encaixe nas peças adjacentes e não precise de retrabalho na montagem.',
      ],
    },
    'injection-molding': {
      name: 'Moldes e moldação por injeção',
      service: 'Moldação por injeção',
      intro: [
        'A moldação por injeção força termoplástico fundido para dentro de um molde fechado de aço ou alumínio, onde arrefece e é extraído como peça acabada. O molde é o principal investimento, por isso a peça tem de ser projetada para a ferramenta: espessura de parede uniforme, saída nas faces paralelas à direção de abertura e uma posição sensata do ponto de injeção evitam a maioria dos rechupes, empenos e linhas de fluxo visíveis.',
        'Os artigos abrangem as regras de projeto para nervuras, torres, encaixes de pressão e dobradiças integrais, como se desmoldam contrassaídas e roscas interiores com gavetas, extratores inclinados, machos desenroscáveis ou colapsáveis, e como a posição da entrada, os canais de alimentação e o arrefecimento influenciam a qualidade e o tempo de ciclo. Comparam também moldes protótipo e de série, moldes de duas e três placas, moldes família, sobremoldação, moldação com insertos e injeção multicomponente.',
        'Os temas de material completam o quadro: a secagem de resinas sensíveis à humidade como o policarbonato, o PBT e a poliamida, as percentagens de material moído, os graus com fibra de vidro e o seu empeno, os bioplásticos, a correspondência de cor entre lotes e os requisitos de sala limpa e rastreabilidade da moldação para uso médico.',
        'O fio condutor é resolver estas questões antes de maquinar o aço, porque alterar um molde acabado custa muito mais do que alterar o projeto da peça no modelo CAD.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materiais e engenharia de superfícies',
      service: 'Acabamento de superfície',
      intro: [
        'O material e o tratamento de superfície são muitas vezes escolhidos tarde, embora determinem a resistência, o peso, o comportamento à corrosão, o desgaste e a facilidade de fabrico. O primeiro passo é comparar as ligas pelas suas propriedades normalizadas, como a resistência à tração, a dureza, a densidade e a condutividade térmica. O segundo é verificar como o material se maquina, conforma ou molda e o que um tratamento térmico ou um revestimento faz às suas dimensões.',
        'Os artigos deste tema comparam metais e plásticos técnicos comuns, por exemplo o alumínio 6061-T6 e 7075-T6, o aço inoxidável 304 e 316L, o titânio grau 2 e grau 5, o latão C360, o cobre-berílio, o POM, a poliamida, o PEEK e o polietileno UHMW. Explicam tratamentos térmicos como o endurecimento por precipitação, a nitruração, o tratamento criogénico e o alívio de tensões.',
        'Os tratamentos de superfície recebem a mesma atenção: anodização tipo II e tipo III, anodização dura e impregnada com PTFE, passivação, níquel químico, zincagem e zinco-níquel, oxidação negra, revestimentos de conversão química, decapagem por jato e polimento. Cada artigo apresenta os compromissos, indica a norma aplicável quando existe e explica o efeito nas tolerâncias e nas cotas finais.',
        'O fio condutor é uma especificação completa no desenho: designação do material, estado, tratamento de superfície e a norma de referência, para que a peça acabada possa ser verificada face a ela.',
      ],
    },
  },
  sv: {
    'cnc-machining': {
      name: 'Strategi för CNC-bearbetning',
      service: 'CNC-bearbetning',
      intro: [
        'Vid CNC-bearbetning avverkas material från ett massivt block, en stång eller en platta, antingen med roterande verktyg (fräsning) eller genom att arbetsstycket roterar mot ett fast verktyg (svarvning). Maskinens räckvidd, uppspänningens styvhet och vilka verktyg som får plats i geometrin begränsar vad som är praktiskt möjligt. Därför avgör beslut i CAD, långt innan en detalj når maskinen, en stor del av kostnaden och noggrannheten.',
        'Artiklarna inom ämnet tar upp de frågor som uppstår före första skäret: när femaxlig bearbetning lönar sig jämfört med flera treaxliga uppspänningar, hur inre hörnradier följer av fräsdiametern, varför djupa fickor och tunna väggar ger vibrationer och hur håldjup, gängtyp och kantbrytningar påverkar bearbetningstiden. De förklarar också hur toleranser och ytjämnhet bör anges, eftersom snävare gränser än funktionen kräver ger långsammare finbearbetning och mer kontroll.',
        'Andra artiklar handlar om fixturer och referensstrategi för detaljer som kräver flera uppspänningar, om processer som kompletterar fräsning och svarvning, till exempel trådgnistning och sänkgnistning, och om materialspecifika strategier för titan, magnesium, keramer och härdat stål, där verktygsslitage och värmekontroll ändrar angreppssättet.',
        'Den röda tråden är att lösa de här frågorna i CAD-modellen innan en ritning släpps, medan en ändring fortfarande kostar lite, så att detaljen blir lättare att spänna upp, snabbare att bearbeta och enklare att kontrollera.',
      ],
    },
    'casting': {
      name: 'Pressgjutning och metallgjutning',
      service: 'Alla tillverkningstjänster',
      intro: [
        'Vid metallgjutning tillverkas detaljer nära slutlig form genom att smält metall hälls eller sprutas in i en form. Högtryckspressgjutning passar tunnväggiga detaljer i aluminium, zink och magnesium i större volymer. Sandgjutning, precisionsgjutning, skalformsgjutning och kokillgjutning täcker större detaljer, stål och gjutjärn samt mindre serier. Varje process har egna gränser för väggtjocklek, släppvinklar, uppnåeliga toleranser, ytfinhet och inre porositet.',
        'Ämnet förklarar hur man konstruerar gjutgods som fylls helt och stelnar utan defekter: jämna väggar, generösa radier, ribbor i stället för tjocka partier, förgjutna hål med rimligt djup och släppvinklar som passar processen. Här jämförs legeringar som aluminium A380 och A356 eller zinksorterna Zamak, de realistiska toleranserna enligt NADCA:s riktlinjer diskuteras, och värmebehandling, vakuumimpregnering av poröst gjutgods, röntgen- och CT-kontroll, plätering och lackering tas upp.',
        'Andra artiklar behandlar ingöt, överlopp och placering av formdelningen, när funktionsytor måste bearbetas efter gjutningen och hur man förbereder förgjutna referensytor för det, samt vid vilken volym gjutning blir billigare än CNC-bearbetning.',
        'Den röda tråden är att lösa de här frågorna innan modellen eller formen tillverkas, eftersom en ändring i ett färdigt gjutverktyg är långsam och dyr, medan en ändring i CAD-modellen nästan inte kostar något.',
      ],
    },
    'sheet-metal': {
      name: 'Plåt och tunnplåtstillverkning',
      service: 'Plåtbearbetning',
      intro: [
        'Plåtdetaljer börjar som plana ämnen som skärs med laser, stans eller vattenskärning och sedan bockas, formas och fogas. Eftersom varje detalj görs av plåt med konstant tjocklek gäller andra konstruktionsregler än vid skärande bearbetning: bockradien, bocktillägget och avståndet från hål och spår till bocklinjen avgör om en detalj kan formas utan sprickor eller deformation.',
        'Ämnet förklarar hur man beräknar utvikningar med K-faktorn, hur bock- och hörnurtag dimensioneras, hur valsriktning och materialtillstånd påverkar den minsta bockradien och hur man kompenserar för återfjädring i rostfritt stål. Det jämför fogningsmetoder som punktsvetsning, TIG-svetsning, clinchning, nitning och inpressningsmuttrar och visar hur en planerad svetsordning håller nere deformationen i stora sammanbyggnader.',
        'Fler artiklar handlar om kapslingar och tätning, ventilationsmönster och gälar, falsade kanter och förstyvningar mot buckling, laserskärning jämfört med stansning och vattenskärning, stansning i följdverktyg för större volymer, skikttjockleken vid pulverlackering och hur toleranser adderas över flera bockningar.',
        'Den röda tråden är att lösa de här frågorna innan utvikningen släpps, så att detaljen bockas som ritad, passar mot sina motdetaljer och inte behöver efterarbete vid monteringen.',
      ],
    },
    'injection-molding': {
      name: 'Verktyg och formsprutning',
      service: 'Formsprutning',
      intro: [
        'Vid formsprutning pressas smält termoplast in i ett slutet verktyg av stål eller aluminium, där den svalnar och stöts ut som en färdig detalj. Verktyget är den stora investeringen, så detaljen måste konstrueras för verktyget: jämn godstjocklek, släppvinkel på ytor parallella med verktygets öppningsriktning och ett genomtänkt ingöt förhindrar de flesta sjunkmärken, skevheter och synliga flytlinjer.',
        'Artiklarna tar upp konstruktionsregler för ribbor, skruvtorn, snäppfästen och filmgångjärn, hur släppningar och invändiga gängor frigörs med slider, lutande utstötare, urskruvningskärnor eller kollapsbara kärnor, och hur ingötets läge, fördelningskanaler och kylkanaler påverkar detaljkvalitet och cykeltid. De jämför också prototyp- och produktionsverktyg, två- och treplattsverktyg, familjeverktyg, överformning, insatsformning och flerkomponentsformsprutning.',
        'Materialfrågor kompletterar bilden: torkning av fuktkänsliga plaster som polykarbonat, PBT och polyamid, andel regranulat, glasfyllda kvaliteter och deras skevhet, bioplaster, färgmatchning mellan batcher samt kraven på renrum och spårbarhet vid formsprutning för medicintekniska produkter.',
        'Den röda tråden är att lösa de här frågorna innan stålet bearbetas, eftersom det kostar betydligt mer att ändra ett färdigt verktyg än att ändra detaljens konstruktion i CAD-modellen.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Material och ytteknik',
      service: 'Ytbehandling',
      intro: [
        'Material och ytbehandling väljs ofta sent, trots att de avgör hållfasthet, vikt, korrosionsegenskaper, slitage och hur lätt en detalj är att tillverka. Första steget är att jämföra sorter efter standardiserade egenskaper som brottgräns, hårdhet, densitet och värmeledningsförmåga. Det andra är att kontrollera hur materialet låter sig bearbetas, formas eller formsprutas och vad en värmebehandling eller beläggning gör med måtten.',
        'Artiklarna inom ämnet jämför vanliga konstruktionsmetaller och plaster, till exempel aluminium 6061-T6 och 7075-T6, rostfritt stål 304 och 316L, titan grad 2 och grad 5, mässing C360, berylliumkoppar, POM, polyamid, PEEK och UHMW-polyeten. De förklarar värmebehandlingar som utskiljningshärdning, nitrering, kryogen behandling och spänningsavlastning.',
        'Ytbehandlingar får lika stor uppmärksamhet: anodisering typ II och typ III, hårdanodisering och PTFE-impregnerad anodisering, passivering, kemisk förnickling, förzinkning och zink-nickel, svartoxidering, kemiska konverteringsskikt, blästring och polering. Varje artikel redovisar avvägningarna, anger den tillämpliga standarden när en sådan finns och förklarar effekten på toleranser och färdiga mått.',
        'Den röda tråden är en fullständig specifikation på ritningen: materialsort, tillstånd, ytbehandling och den standard som gäller, så att den färdiga detaljen kan kontrolleras mot den.',
      ],
    },
  },
  da: {
    'cnc-machining': {
      name: 'Strategi for CNC-bearbejdning',
      service: 'CNC-bearbejdning',
      intro: [
        'Ved CNC-bearbejdning fjernes materiale fra en massiv blok, stang eller plade, enten med roterende værktøjer (fræsning) eller ved at emnet drejer mod et fast værktøj (drejning). Maskinens rækkevidde, opspændingens stivhed og hvilke værktøjer der passer ind i geometrien, begrænser hvad der er praktisk muligt. Derfor fastlægger beslutninger i CAD, længe før et emne når maskinen, en stor del af omkostningen og nøjagtigheden.',
        'Artiklerne om dette emne behandler de spørgsmål, der opstår før første spån: hvornår femakset bearbejdning kan betale sig frem for flere treaksede opspændinger, hvordan indvendige hjørneradier følger af fræserens diameter, hvorfor dybe lommer og tynde vægge giver vibrationer, og hvordan huldybde, gevindtype og kantbrydninger ændrer bearbejdningstiden. De forklarer også, hvordan tolerancer og overfladeruhed bør angives, fordi snævrere grænser end funktionen kræver, giver langsommere sletbearbejdning og mere kontrol.',
        'Andre artikler handler om opspænding og referencestrategi for emner med flere opspændinger, om processer der supplerer fræsning og drejning, som trådgnistning og sænkgnistning, og om materialespecifikke strategier for titanium, magnesium, keramik og hærdet stål, hvor værktøjsslid og varmestyring ændrer fremgangsmåden.',
        'Den røde tråd er at afklare disse spørgsmål i CAD-modellen, før en tegning frigives, mens en ændring stadig koster lidt, så emnet bliver lettere at spænde op, hurtigere at bearbejde og enklere at kontrollere.',
      ],
    },
    'casting': {
      name: 'Trykstøbning og metalstøbning',
      service: 'Alle produktionsydelser',
      intro: [
        'Ved metalstøbning fremstilles emner tæt på den endelige form ved at hælde eller sprøjte flydende metal ind i en form. Højtrykstrykstøbning egner sig til tyndvæggede emner i aluminium, zink og magnesium i større mængder. Sandstøbning, præcisionsstøbning, skalformstøbning og kokillestøbning dækker større emner, stål og støbejern samt mindre serier. Hver proces har sine egne grænser for vægtykkelse, slip, opnåelige tolerancer, overfladefinish og indre porøsitet.',
        'Emnet forklarer, hvordan man konstruerer støbeemner, der fyldes helt og størkner uden fejl: ensartede vægge, rummelige radier, ribber i stedet for tykke partier, forstøbte huller med fornuftig dybde og slipvinkler, der passer til processen. Det sammenligner legeringer som aluminium A380 og A356 eller Zamak-zinksorterne, gennemgår de realistiske tolerancer i NADCA-retningslinjerne og behandler varmebehandling, vakuumimprægnering af porøse emner, røntgen- og CT-kontrol, galvanisering og lakering.',
        'Andre artikler ser på indløbssystemer, overløb og placering af formdelingen, på hvornår funktionsflader skal bearbejdes efter støbningen, og hvordan man forbereder forstøbte referenceflader til det, og på ved hvilken mængde støbning bliver billigere end CNC-bearbejdning.',
        'Den røde tråd er at afklare disse spørgsmål, før modellen eller formen fremstilles, fordi en ændring af et færdigt støbeværktøj er langsom og dyr, mens en ændring i CAD-modellen næsten intet koster.',
      ],
    },
    'sheet-metal': {
      name: 'Pladearbejde og fremstilling',
      service: 'Pladearbejde',
      intro: [
        'Pladeemner starter som plane udfoldninger, der skæres med laser, stansning eller vandskæring og derefter bukkes, formes og samles. Fordi hvert element laves af plade med konstant tykkelse, gælder andre konstruktionsregler end ved spåntagende bearbejdning: bukkeradius, bukketillæg og afstanden fra huller og slidser til bukkelinjen afgør, om et emne kan formes uden revner eller deformation.',
        'Emnet forklarer, hvordan man beregner udfoldninger med K-faktoren, hvordan bukke- og hjørneudsparinger dimensioneres, hvordan valseretning og materialetilstand påvirker den mindste bukkeradius, og hvordan man kompenserer for tilbagefjedring i rustfrit stål. Det sammenligner samlemetoder som punktsvejsning, TIG-svejsning, clinching, nitning og indpresningsmøtrikker og viser, hvordan en planlagt svejserækkefølge holder deformationen af store samlinger nede.',
        'Flere artikler handler om kabinetter og tætning, ventilationsmønstre og gæller, falsede kanter og afstivninger mod buler, laserskæring sammenlignet med stansning og vandskæring, stansning i følgeværktøj ved større mængder, lagtykkelsen ved pulverlakering og hvordan tolerancer lægges sammen over flere bukninger.',
        'Den røde tråd er at afklare disse spørgsmål, før udfoldningen frigives, så emnet bukkes som tegnet, passer til de tilstødende dele og ikke kræver efterarbejde ved montagen.',
      ],
    },
    'injection-molding': {
      name: 'Værktøjer og sprøjtestøbning',
      service: 'Sprøjtestøbning',
      intro: [
        'Ved sprøjtestøbning presses smeltet termoplast ind i et lukket værktøj af stål eller aluminium, hvor det køler af og stødes ud som et færdigt emne. Værktøjet er den store investering, så emnet skal konstrueres til værktøjet: ensartet godstykkelse, slip på flader parallelt med værktøjets åbneretning og en gennemtænkt indløbsplacering forhindrer de fleste indsynkninger, vridninger og synlige flydelinjer.',
        'Artiklerne gennemgår konstruktionsregler for ribber, skruetårne, snaplåse og filmhængsler, hvordan underskæringer og indvendige gevind frigøres med slæder, skrå udstødere, udskruningskerner eller sammenklappelige kerner, og hvordan indløbets placering, fordelerkanaler og kølekanaler påvirker emnekvalitet og cyklustid. De sammenligner også prototype- og produktionsværktøjer, to- og trepladeværktøjer, familieværktøjer, overstøbning, indlægsstøbning og flerkomponentstøbning.',
        'Materialeemner fuldender billedet: tørring af fugtfølsomme plasttyper som polycarbonat, PBT og polyamid, andelen af regenerat, glasfyldte kvaliteter og deres vridning, bioplast, farvetilpasning mellem batcher samt kravene til renrum og sporbarhed ved sprøjtestøbning til medicinsk brug.',
        'Den røde tråd er at afklare disse spørgsmål, før stålet bearbejdes, fordi det koster langt mere at ændre et færdigt værktøj end at ændre emnets konstruktion i CAD-modellen.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materialer og overfladeteknik',
      service: 'Overfladebehandling',
      intro: [
        'Materiale og overfladebehandling vælges ofte sent, selv om de afgør styrke, vægt, korrosionsforhold, slid og hvor let et emne er at fremstille. Første skridt er at sammenligne kvaliteter ud fra standardiserede egenskaber som trækstyrke, hårdhed, densitet og varmeledningsevne. Andet skridt er at undersøge, hvordan materialet lader sig bearbejde, forme eller sprøjtestøbe, og hvad en varmebehandling eller belægning gør ved målene.',
        'Artiklerne om dette emne sammenligner almindelige konstruktionsmetaller og plasttyper, for eksempel aluminium 6061-T6 og 7075-T6, rustfrit stål 304 og 316L, titanium grade 2 og grade 5, messing C360, berylliumkobber, POM, polyamid, PEEK og UHMW-polyethylen. De forklarer varmebehandlinger som udskillelseshærdning, nitrering, kryogen behandling og spændingsudglødning.',
        'Overfladebehandlinger får samme opmærksomhed: anodisering type II og type III, hårdanodisering og PTFE-imprægneret anodisering, passivering, kemisk nikkel, forzinkning og zink-nikkel, sortoxidering, kemiske konverteringslag, blæsning og polering. Hver artikel gennemgår afvejningerne, nævner den relevante standard, når der findes en, og forklarer virkningen på tolerancer og færdige mål.',
        'Den røde tråd er en fuldstændig specifikation på tegningen: materialekvalitet, tilstand, overfladebehandling og den standard, der henvises til, så det færdige emne kan kontrolleres op imod den.',
      ],
    },
  },
  fi: {
    'cnc-machining': {
      name: 'CNC-koneistuksen strategiat',
      service: 'CNC-koneistus',
      intro: [
        'CNC-koneistuksessa materiaalia poistetaan umpinaisesta aihiosta, tangosta tai levystä joko pyörivillä työkaluilla (jyrsintä) tai pyörittämällä kappaletta paikallaan olevaa työkalua vasten (sorvaus). Koneen ulottuvuus, kiinnityksen jäykkyys ja se, mitkä työkalut mahtuvat geometriaan, rajaavat sitä, mikä on käytännössä mahdollista. Siksi CAD-mallissa tehdyt ratkaisut määräävät suuren osan kappaleen kustannuksista ja tarkkuudesta jo kauan ennen kuin kappale päätyy koneelle.',
        'Tämän aiheen artikkelit käsittelevät kysymyksiä, jotka ratkaistaan ennen ensimmäistä lastua: milloin viisiakselinen koneistus kannattaa verrattuna useaan kolmiakseliseen kiinnitykseen, miten sisänurkkien säteet määräytyvät jyrsimen halkaisijasta, miksi syvät taskut ja ohuet seinämät aiheuttavat värähtelyä ja miten reiän syvyys, kierretyyppi ja särmien viisteet muuttavat koneistusaikaa. Ne selittävät myös, miten toleranssit ja pinnankarheus kannattaa määrittää, koska toimintaa tiukemmat rajat tarkoittavat hitaampia viimeistelylastuja ja enemmän mittauksia.',
        'Muut artikkelit käsittelevät kiinnittimiä ja perustestrategiaa kappaleille, jotka vaativat useita kiinnityksiä, jyrsintää ja sorvausta täydentäviä menetelmiä, kuten lankasähkökipinätyöstöä ja upotuskipinätyöstöä, sekä materiaalikohtaisia strategioita titaanille, magnesiumille, keraameille ja karkaistulle teräkselle, joissa työkalun kuluminen ja lämmönhallinta muuttavat lähestymistapaa.',
        'Yhteinen ajatus on ratkaista nämä kysymykset CAD-mallissa ennen piirustuksen julkaisua, kun muutos on vielä halpa. Silloin kappale on helpompi kiinnittää, nopeampi koneistaa ja yksinkertaisempi tarkastaa, ja piirustuksen merkinnät vastaavat sitä, mitä kappaleelta todella vaaditaan.',
      ],
    },
    'casting': {
      name: 'Painevalu ja metallivalu',
      service: 'Kaikki valmistuspalvelut',
      intro: [
        'Metallivalussa valmistetaan lähes lopullisen muotoisia kappaleita kaatamalla tai ruiskuttamalla sulaa metallia muottiin. Korkeapainevalu sopii ohutseinäisille alumiini-, sinkki- ja magnesiumkappaleille suurissa sarjoissa. Hiekkavalu, tarkkuusvalu, kuorimuottivalu ja kokillivalu kattavat suuremmat kappaleet, teräkset ja valuraudat sekä pienemmät sarjat. Jokaisella menetelmällä on omat rajansa seinämänpaksuudelle, päästöille, saavutettaville toleransseille, pinnanlaadulle ja sisäiselle huokoisuudelle.',
        'Aihe selittää, miten suunnitellaan valukappaleita, jotka täyttyvät kokonaan ja jähmettyvät virheettömästi: tasaiset seinämät, riittävät pyöristykset, rivat paksujen kohtien sijaan, kohtuullisen syvät valetut reiät ja menetelmään sopivat päästökulmat. Siinä verrataan seoksia, kuten alumiineja A380 ja A356 tai Zamak-sinkkilaatuja, käydään läpi NADCA-ohjeiden realistiset toleranssit ja käsitellään lämpökäsittelyä, huokoisten valujen tyhjiöimpregnointia, röntgen- ja CT-tarkastusta, pinnoitusta ja maalausta.',
        'Muut artikkelit tarkastelevat valukanavistoa, ylijuoksuja ja jakotason sijoittelua, sitä milloin toiminnalliset pinnat on koneistettava valun jälkeen ja miten sitä varten suunnitellaan valetut perustepinnat, sekä sitä, millä määrällä valaminen tulee edullisemmaksi kuin CNC-koneistus.',
        'Yhteinen ajatus on ratkaista nämä kysymykset ennen kuin malli tai muotti valmistetaan, koska valmiin valutyökalun muuttaminen on hidasta ja kallista, kun taas muutos CAD-mallissa ei maksa juuri mitään. Hyvin suunniteltu valukappale vähentää myös jälkikoneistuksen ja tarkastuksen tarvetta.',
      ],
    },
    'sheet-metal': {
      name: 'Ohutlevytyö ja hitsatut rakenteet',
      service: 'Levytyöstö',
      intro: [
        'Ohutlevyosat alkavat tasaisina aihioina, jotka leikataan laserilla, lävistämällä tai vesileikkauksella ja sen jälkeen taivutetaan, muovataan ja liitetään. Koska jokainen muoto tehdään vakiopaksuisesta levystä, suunnittelusäännöt poikkeavat koneistuksesta: taivutussäde, taivutusvara sekä reikien ja urien etäisyys taivutuslinjasta ratkaisevat, voidaanko osa muovata ilman halkeamia tai vääntymiä.',
        'Aihe selittää, miten levitykset lasketaan K-kertoimella, miten taivutus- ja nurkkavapautukset mitoitetaan, miten valssaussuunta ja materiaalin käsittelytila vaikuttavat pienimpään taivutussäteeseen ja miten ruostumattoman teräksen takaisinjousto kompensoidaan. Siinä verrataan liitosmenetelmiä, kuten pistehitsausta, TIG-hitsausta, puristusliittämistä, niittausta ja puristusmuttereita, ja näytetään, miten suunniteltu hitsausjärjestys pitää suurten kokoonpanojen vääntymät hallinnassa.',
        'Lisäartikkelit käsittelevät koteloita ja tiivistystä, tuuletusreikäkuvioita ja säleikköjä, reunan käänteitä ja jäykisteitä lommoutumista vastaan, laserleikkausta verrattuna lävistykseen ja vesileikkaukseen, jatkuvatoimista meistotyökalua suurille sarjoille, jauhemaalin kerrospaksuutta sekä toleranssien kertymistä useiden taivutusten yli.',
        'Yhteinen ajatus on ratkaista nämä kysymykset ennen levityksen julkaisua. Silloin osa taipuu piirustuksen mukaisesti, sopii yhteen vastakappaleidensa kanssa eikä vaadi jälkityötä kokoonpanossa. Huolellisesti mitoitettu levitys tekee myös leikkauksesta ja särmäyksestä toistettavaa sarjasta toiseen.',
      ],
    },
    'injection-molding': {
      name: 'Muotit ja ruiskuvalu',
      service: 'Ruiskuvalu',
      intro: [
        'Ruiskuvalussa sula kestomuovi puristetaan suljettuun teräs- tai alumiinimuottiin, jossa se jäähtyy ja ulostyönnetään valmiina kappaleena. Muotti on suurin investointi, joten kappale on suunniteltava muotille sopivaksi: tasainen seinämänpaksuus, päästöt muotin avautumissuunnan suuntaisilla pinnoilla ja harkittu portin paikka estävät useimmat imukuopat, vääntymät ja näkyvät virtausjäljet.',
        'Artikkelit käsittelevät ripojen, ruuvitornien, napsautusliitosten ja kalvosaranoiden suunnittelusääntöjä, sitä miten vastapäästöt ja sisäkierteet irrotetaan liukujen, vinojen ulostyöntimien, kierrekeernojen tai kokoontaittuvien keernojen avulla, sekä portin sijainnin, jakokanaviston ja jäähdytyskanavien vaikutusta laatuun ja jaksonaikaan. Ne vertailevat myös prototyyppi- ja tuotantomuotteja, kaksi- ja kolmilevymuotteja, perhemuotteja, päällevalua, inserttivalua ja monikomponenttivalua.',
        'Materiaaliaiheet täydentävät kokonaisuuden: kosteudelle herkkien muovien, kuten polykarbonaatin, PBT:n ja polyamidin, kuivaus, rouheen osuus, lasikuituvahvisteiset laadut ja niiden vääntyminen, biomuovit, värien vastaavuus erien välillä sekä lääkinnällisten tuotteiden ruiskuvalun puhdastila- ja jäljitettävyysvaatimukset.',
        'Yhteinen ajatus on ratkaista nämä kysymykset ennen kuin terästä aletaan työstää, koska valmiin muotin muuttaminen maksaa moninkertaisesti enemmän kuin kappaleen suunnittelun muuttaminen CAD-mallissa. Muottia varten suunniteltu kappale täyttyy tasaisesti, jäähtyy hallitusti ja irtoaa muotista ilman jälkiä.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materiaalit ja pintatekniikka',
      service: 'Pinnan viimeistely',
      intro: [
        'Materiaali ja pintakäsittely valitaan usein myöhään, vaikka ne ratkaisevat lujuuden, painon, korroosiokäyttäytymisen, kulumisen ja sen, kuinka helposti kappale voidaan valmistaa. Ensimmäinen vaihe on verrata laatuja standardoitujen ominaisuuksien, kuten vetolujuuden, kovuuden, tiheyden ja lämmönjohtavuuden, perusteella. Toinen vaihe on tarkistaa, miten materiaali koneistuu, muovautuu tai ruiskuvaletaan ja mitä lämpökäsittely tai pinnoite tekee sen mitoille.',
        'Tämän aiheen artikkelit vertailevat yleisiä rakennemetalleja ja muoveja, esimerkiksi alumiineja 6061-T6 ja 7075-T6, ruostumattomia teräksiä 304 ja 316L, titaanin laatuja 2 ja 5, messinkiä C360, berylliumkuparia, POM:ia, polyamidia, PEEK:iä ja UHMW-polyeteeniä. Ne selittävät lämpökäsittelyjä, kuten erkautuskarkaisua, typetystä, kryogeenistä käsittelyä ja jännityksenpoistohehkutusta.',
        'Pintakäsittelyt saavat saman huomion: anodisointi tyypit II ja III, kova-anodisointi ja PTFE-kyllästetty anodisointi, passivointi, kemiallinen nikkeli, sinkitys ja sinkki-nikkeli, mustaoksidointi, kemialliset konversiopinnoitteet, suihkupuhallus ja kiillotus. Jokainen artikkeli esittelee kompromissit, mainitsee soveltuvan standardin, jos sellainen on, ja selittää vaikutuksen toleransseihin ja valmiisiin mittoihin.',
        'Yhteinen ajatus on täydellinen määrittely piirustuksessa: materiaalilaatu, toimitustila, pintakäsittely ja viitattu standardi. Silloin valmis kappale voidaan tarkastaa sitä vasten, ja jokainen valmistusvaihe tietää, mitä siltä odotetaan.',
      ],
    },
  },
  nb: {
    'cnc-machining': {
      name: 'Strategi for CNC-maskinering',
      service: 'CNC-maskinering',
      intro: [
        'Ved CNC-maskinering fjernes materiale fra en massiv blokk, stang eller plate, enten med roterende verktøy (fresing) eller ved at emnet roterer mot et fast verktøy (dreiing). Maskinens rekkevidde, oppspenningens stivhet og hvilke verktøy som får plass i geometrien, begrenser hva som er praktisk mulig. Derfor avgjør valg i CAD, lenge før en del kommer til maskinen, en stor del av kostnaden og nøyaktigheten.',
        'Artiklene om dette emnet tar for seg spørsmålene som dukker opp før første kutt: når femakset maskinering lønner seg sammenlignet med flere treaksede oppspenninger, hvordan innvendige hjørneradier følger av freserens diameter, hvorfor dype lommer og tynne vegger gir vibrasjoner, og hvordan hulldybde, gjengetype og kantbrekk endrer maskineringstiden. De forklarer også hvordan toleranser og overflateruhet bør angis, fordi strammere grenser enn funksjonen krever gir langsommere sluttbearbeiding og mer kontroll.',
        'Andre artikler handler om oppspenning og referansestrategi for deler som krever flere oppspenninger, om prosesser som utfyller fresing og dreiing, som trådgnisting og senkgnisting, og om materialspesifikke strategier for titan, magnesium, keramer og herdet stål, der verktøyslitasje og varmekontroll endrer fremgangsmåten.',
        'Den røde tråden er å avklare disse spørsmålene i CAD-modellen før en tegning frigis, mens en endring fortsatt koster lite, slik at delen blir lettere å spenne opp, raskere å maskinere og enklere å kontrollere.',
      ],
    },
    'casting': {
      name: 'Trykkstøping og metallstøping',
      service: 'Alle produksjonstjenester',
      intro: [
        'Ved metallstøping lages deler nær endelig form ved at flytende metall helles eller sprøytes inn i en form. Høytrykksstøping egner seg for tynnveggede deler i aluminium, sink og magnesium i større volumer. Sandstøping, presisjonsstøping, skallformstøping og kokillestøping dekker større deler, stål og støpejern og mindre serier. Hver prosess har egne grenser for veggtykkelse, slipp, oppnåelige toleranser, overflatefinish og indre porøsitet.',
        'Emnet forklarer hvordan man konstruerer støpegods som fylles helt og størkner uten feil: jevne vegger, romslige radier, ribber i stedet for tykke partier, forstøpte hull med fornuftig dybde og slippvinkler som passer prosessen. Det sammenligner legeringer som aluminium A380 og A356 eller Zamak-sinksortene, gjennomgår de realistiske toleransene i NADCA-retningslinjene og behandler varmebehandling, vakuumimpregnering av porøst støpegods, røntgen- og CT-kontroll, plettering og lakkering.',
        'Andre artikler ser på innløpssystemer, overløp og plassering av formdelingen, på når funksjonsflater må maskineres etter støpingen og hvordan man forbereder forstøpte referanseflater for det, og på ved hvilket volum støping blir billigere enn CNC-maskinering.',
        'Den røde tråden er å avklare disse spørsmålene før modellen eller formen lages, fordi en endring av et ferdig støpeverktøy er treg og dyr, mens en endring i CAD-modellen nesten ikke koster noe.',
      ],
    },
    'sheet-metal': {
      name: 'Platearbeid og tilvirkning',
      service: 'Platearbeid',
      intro: [
        'Platedeler starter som plane utbrettinger som skjæres med laser, stansing eller vannskjæring og deretter bøyes, formes og sammenføyes. Fordi hvert element lages av plate med konstant tykkelse, gjelder andre konstruksjonsregler enn ved sponfraskillende bearbeiding: bøyeradius, bøyetillegg og avstanden fra hull og spor til bøyelinjen avgjør om en del kan formes uten sprekker eller deformasjon.',
        'Emnet forklarer hvordan man beregner utbrettinger med K-faktoren, hvordan bøye- og hjørneutsparinger dimensjoneres, hvordan valseretning og materialtilstand påvirker minste bøyeradius, og hvordan man kompenserer for tilbakefjæring i rustfritt stål. Det sammenligner sammenføyningsmetoder som punktsveising, TIG-sveising, clinching, nagling og innpressingsmuttere, og viser hvordan en planlagt sveiserekkefølge holder deformasjonen av store sammenstillinger nede.',
        'Flere artikler handler om kapslinger og tetting, ventilasjonsmønstre og gjeller, falsede kanter og avstivninger mot bulking, laserskjæring sammenlignet med stansing og vannskjæring, stansing i følgeverktøy for større volumer, lagtykkelsen ved pulverlakkering og hvordan toleranser summeres over flere bøyer.',
        'Den røde tråden er å avklare disse spørsmålene før utbrettingen frigis, slik at delen bøyes som tegnet, passer mot tilstøtende deler og ikke trenger etterarbeid ved montering.',
      ],
    },
    'injection-molding': {
      name: 'Verktøy og sprøytestøping',
      service: 'Sprøytestøping',
      intro: [
        'Ved sprøytestøping presses smeltet termoplast inn i et lukket verktøy av stål eller aluminium, der det kjøles ned og støtes ut som en ferdig del. Verktøyet er den store investeringen, så delen må konstrueres for verktøyet: jevn godstykkelse, slipp på flater parallelt med verktøyets åpneretning og en gjennomtenkt innløpsplassering forhindrer de fleste innsynkninger, vridninger og synlige flytlinjer.',
        'Artiklene tar for seg konstruksjonsregler for ribber, skruetårn, klikkforbindelser og filmhengsler, hvordan undersnitt og innvendige gjenger frigjøres med sleider, skrå utstøtere, utskruingskjerner eller sammenleggbare kjerner, og hvordan innløpets plassering, fordelingskanaler og kjølekanaler påvirker kvalitet og syklustid. De sammenligner også prototyp- og produksjonsverktøy, to- og treplateverktøy, familieverktøy, overstøping, innleggsstøping og flerkomponentstøping.',
        'Materialtemaer fullfører bildet: tørking av fuktfølsomme plasttyper som polykarbonat, PBT og polyamid, andelen regranulat, glassfylte kvaliteter og vridningen deres, bioplast, fargetilpasning mellom batcher og kravene til renrom og sporbarhet ved sprøytestøping for medisinsk bruk.',
        'Den røde tråden er å avklare disse spørsmålene før stålet bearbeides, fordi det koster langt mer å endre et ferdig verktøy enn å endre delens konstruksjon i CAD-modellen.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materialer og overflateteknikk',
      service: 'Overflatebehandling',
      intro: [
        'Materiale og overflatebehandling velges ofte sent, selv om de avgjør styrke, vekt, korrosjonsegenskaper, slitasje og hvor lett en del er å lage. Første steg er å sammenligne kvaliteter etter standardiserte egenskaper som strekkfasthet, hardhet, tetthet og varmeledningsevne. Andre steg er å sjekke hvordan materialet lar seg maskinere, forme eller sprøytestøpe, og hva en varmebehandling eller et belegg gjør med målene.',
        'Artiklene om dette emnet sammenligner vanlige konstruksjonsmetaller og plasttyper, for eksempel aluminium 6061-T6 og 7075-T6, rustfritt stål 304 og 316L, titan grad 2 og grad 5, messing C360, berylliumkobber, POM, polyamid, PEEK og UHMW-polyetylen. De forklarer varmebehandlinger som utskillingsherding, nitrering, kryogen behandling og spenningsavlastning.',
        'Overflatebehandlinger får samme oppmerksomhet: anodisering type II og type III, hardanodisering og PTFE-impregnert anodisering, passivering, kjemisk nikkel, forsinking og sink-nikkel, sortoksidering, kjemiske konverteringsbelegg, blåsing og polering. Hver artikkel går gjennom avveiningene, nevner den aktuelle standarden når en slik finnes, og forklarer virkningen på toleranser og ferdige mål.',
        'Den røde tråden er en fullstendig spesifikasjon på tegningen: materialkvalitet, tilstand, overflatebehandling og standarden det vises til, slik at den ferdige delen kan kontrolleres mot den.',
      ],
    },
  },
  hu: {
    'cnc-machining': {
      name: 'CNC megmunkálási stratégia',
      service: 'CNC megmunkálás',
      intro: [
        'A CNC megmunkálás tömör blokkból, rúdból vagy lemezből távolít el anyagot, vagy forgó szerszámokkal (marás), vagy úgy, hogy a munkadarab forog egy álló szerszámmal szemben (esztergálás). A gép elérhetősége, a befogás merevsége és az, hogy mely szerszámok férnek be a geometriába, mind korlátozzák, mi valósítható meg a gyakorlatban. Ezért a CAD-ben hozott döntések, jóval azelőtt, hogy az alkatrész a gépre kerül, nagyrészt meghatározzák a költséget és a pontosságot.',
        'A téma cikkei azokat a kérdéseket tárgyalják, amelyek az első forgács előtt felmerülnek: mikor éri meg az ötengelyes megmunkálás több háromtengelyes befogással szemben, hogyan következnek a belső saroklekerekítések a maró átmérőjéből, miért okoznak rezgést a mély zsebek és a vékony falak, és hogyan változtatja a megmunkálási időt a furatmélység, a menettípus és az élletörés. Azt is elmagyarázzák, hogyan kell a tűréseket és a felületi érdességet megadni, mert a funkciónál szigorúbb határok lassabb simító fogásokat és több ellenőrzést jelentenek.',
        'További cikkek foglalkoznak a több befogást igénylő alkatrészek készülékezésével és bázisstratégiájával, a marást és esztergálást kiegészítő eljárásokkal, például a huzalos és süllyesztő szikraforgácsolással, valamint a titánra, magnéziumra, kerámiákra és edzett acélra jellemző stratégiákkal, ahol a szerszámkopás és a hőkezelés megváltoztatja a megközelítést.',
        'A közös cél, hogy ezeket a kérdéseket a CAD-modellben döntsük el a rajz kiadása előtt, amíg egy módosítás még olcsó, így az alkatrész könnyebben befogható, gyorsabban megmunkálható és egyszerűbben ellenőrizhető.',
      ],
    },
    'casting': {
      name: 'Nyomásos öntés és fémöntés',
      service: 'Összes gyártási szolgáltatás',
      intro: [
        'A fémöntés a végső alakhoz közeli alkatrészeket állít elő úgy, hogy olvadt fémet öntenek vagy fröccsentenek egy formába. A nagynyomású öntés vékony falú alumínium-, cink- és magnéziumalkatrészekhez való nagyobb darabszámban. A homoköntés, a precíziós öntés, a héjformázás és a kokillaöntés a nagyobb alkatrészeket, az acélokat és öntöttvasakat, valamint a kisebb sorozatokat fedi le. Minden eljárásnak megvannak a saját korlátai a falvastagság, a formázási ferdeség, az elérhető tűrések, a felületminőség és a belső porozitás tekintetében.',
        'A téma elmagyarázza, hogyan kell olyan öntvényeket tervezni, amelyek teljesen kitöltődnek és hibátlanul dermednek meg: egyenletes falak, bőséges lekerekítések, vastag keresztmetszetek helyett bordák, ésszerű mélységű magolt furatok és az eljáráshoz illő formázási ferdeségek. Összehasonlítja az ötvözeteket, például az A380 és A356 alumíniumot vagy a Zamak cinkötvözeteket, ismerteti a NADCA-irányelvek reális tűréseit, és foglalkozik a hőkezeléssel, a porózus öntvények vákuumimpregnálásával, a röntgen- és CT-vizsgálattal, a galvanizálással és a festéssel.',
        'Más cikkek a beömlőrendszert, a túlfolyókat és az osztósík elhelyezését vizsgálják, azt, hogy mikor kell a funkcionális felületeket öntés után megmunkálni és ehhez hogyan kell öntött bázisfelületeket tervezni, valamint azt, hogy milyen darabszámtól lesz az öntés olcsóbb a CNC megmunkálásnál.',
        'A közös cél, hogy ezeket a kérdéseket a mintázat vagy a szerszám elkészítése előtt döntsük el, mert egy kész öntőszerszám módosítása lassú és drága, míg a CAD-modell módosítása szinte semmibe sem kerül.',
      ],
    },
    'sheet-metal': {
      name: 'Lemezmegmunkálás és szerkezetgyártás',
      service: 'Lemezfeldolgozás',
      intro: [
        'A lemezalkatrészek sík kiterítésekként kezdődnek, amelyeket lézerrel, lyukasztással vagy vízsugárral vágnak ki, majd hajlítanak, alakítanak és kötnek össze. Mivel minden elem állandó vastagságú lemezből készül, a tervezési szabályok eltérnek a forgácsolástól: a hajlítási sugár, a hajlítási ráhagyás és a furatok, hornyok távolsága a hajlítási vonaltól dönti el, hogy az alkatrész repedés és torzulás nélkül alakítható-e.',
        'A téma elmagyarázza, hogyan kell a kiterítést a K-tényezővel kiszámítani, hogyan kell a hajlítási és sarokkivágásokat méretezni, hogyan befolyásolja a hengerlési irány és az anyagállapot a legkisebb hajlítási sugarat, és hogyan lehet a rozsdamentes acél visszarugózását kompenzálni. Összehasonlítja a kötési módokat, például a ponthegesztést, a TIG-hegesztést, a clinchelést, a szegecselést és a besajtolható anyákat, és bemutatja, hogyan tartja kordában egy megtervezett hegesztési sorrend a nagy szerkezetek vetemedését.',
        'További cikkek a házakkal és tömítésükkel, a szellőzőmintázatokkal és zsalukkal, a peremezéssel és a horpadás elleni merevítésekkel, a lézervágás és a lyukasztás, illetve a vízsugaras vágás összevetésével, a nagyobb sorozatokhoz való sorozatszerszámos sajtolással, a porfestés rétegvastagságával és a több hajlításon átívelő tűréshalmozódással foglalkoznak.',
        'A közös cél, hogy ezeket a kérdéseket a kiterítés kiadása előtt döntsük el, így az alkatrész a rajz szerint hajlik, illeszkedik a kapcsolódó alkatrészekhez, és nem igényel utómunkát a szereléskor.',
      ],
    },
    'injection-molding': {
      name: 'Szerszámgyártás és fröccsöntés',
      service: 'Fröccsöntés',
      intro: [
        'A fröccsöntés során az olvadt hőre lágyuló műanyagot zárt acél- vagy alumíniumszerszámba préselik, ahol lehűl, majd kész alkatrészként kilökik. A szerszám a fő beruházás, ezért az alkatrészt a szerszámhoz kell tervezni: az egyenletes falvastagság, a nyitási iránnyal párhuzamos felületek formázási ferdesége és a jól megválasztott beömlési pont megelőzi a legtöbb beszívódást, vetemedést és látható folyási vonalat.',
        'A cikkek a bordák, csavarcsonkok, pattintható kötések és filmzsanérok tervezési szabályait tárgyalják, azt, hogyan szabadíthatók ki az alámetszések és belső menetek tolókákkal, ferde kilökőkkel, kicsavarodó vagy összecsukható magokkal, valamint azt, hogyan hat a beömlés helye, az elosztócsatornák és a hűtőcsatornák a minőségre és a ciklusidőre. Összehasonlítják a prototípus- és sorozatszerszámokat, a két- és háromlapos szerszámokat, a családi szerszámokat, a ráfröccsöntést, a betétes fröccsöntést és a többkomponensű fröccsöntést is.',
        'Az anyagokkal kapcsolatos témák teszik teljessé a képet: a nedvességre érzékeny műanyagok, például a polikarbonát, a PBT és a poliamid szárítása, a darálék aránya, az üvegszál-erősítésű típusok és vetemedésük, a bioműanyagok, a gyártási tételek közötti színegyeztetés, valamint az orvostechnikai fröccsöntés tisztatéri és nyomonkövethetőségi követelményei.',
        'A közös cél, hogy ezeket a kérdéseket az acél megmunkálása előtt döntsük el, mert egy kész szerszám módosítása sokkal többe kerül, mint az alkatrész tervének módosítása a CAD-modellben.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Anyagok és felülettechnika',
      service: 'Felületkezelés',
      intro: [
        'Az anyagot és a felületkezelést gyakran későn választják ki, pedig ezek határozzák meg a szilárdságot, a tömeget, a korrózióállóságot, a kopást és azt, hogy mennyire könnyen gyártható egy alkatrész. Az első lépés a minőségek összehasonlítása szabványos jellemzőik, például a szakítószilárdság, a keménység, a sűrűség és a hővezető képesség alapján. A második annak ellenőrzése, hogyan forgácsolható, alakítható vagy fröccsönthető az anyag, és mit tesz a méreteivel egy hőkezelés vagy bevonat.',
        'A téma cikkei gyakori szerkezeti fémeket és műanyagokat hasonlítanak össze, például a 6061-T6 és 7075-T6 alumíniumot, a 304 és 316L rozsdamentes acélt, a 2-es és 5-ös minőségű titánt, a C360 sárgarezet, a berilliumbronzot, a POM-ot, a poliamidot, a PEEK-et és az UHMW polietilént. Elmagyarázzák az olyan hőkezeléseket, mint a kiválásos keményítés, a nitridálás, a kriogén kezelés és a feszültségmentesítő izzítás.',
        'A felületkezelések ugyanekkora figyelmet kapnak: II. és III. típusú anodizálás, kemény és PTFE-impregnált eloxálás, passziválás, kémiai nikkelezés, horganyzás és cink-nikkel bevonat, feketítés, kémiai konverziós bevonatok, szemcseszórás és polírozás. Minden cikk bemutatja a kompromisszumokat, megnevezi a vonatkozó szabványt, ha van ilyen, és elmagyarázza a tűrésekre és a kész méretekre gyakorolt hatást.',
        'A közös cél a teljes előírás a rajzon: anyagminőség, állapot, felületkezelés és a hivatkozott szabvány, hogy a kész alkatrészt ehhez lehessen ellenőrizni.',
      ],
    },
  },
  cs: {
    'cnc-machining': {
      name: 'Strategie CNC obrábění',
      service: 'CNC obrábění',
      intro: [
        'CNC obrábění odebírá materiál z plného bloku, tyče nebo desky, buď rotujícími nástroji (frézování), nebo otáčením obrobku proti pevnému nástroji (soustružení). Dosah stroje, tuhost upnutí a to, které nástroje se vejdou do geometrie, omezují, co je v praxi proveditelné. Proto rozhodnutí v CAD, dlouho předtím, než díl dorazí na stroj, určují velkou část jeho ceny a přesnosti.',
        'Články v tomto tématu se věnují otázkám, které vyvstávají před prvním řezem: kdy se vyplatí pětiosé obrábění oproti několika tříosým upnutím, jak vnitřní rádiusy rohů vyplývají z průměru frézy, proč hluboké kapsy a tenké stěny způsobují chvění a jak hloubka otvorů, typ závitu a sražení hran mění čas obrábění. Vysvětlují také, jak předepisovat tolerance a drsnost povrchu, protože užší meze, než vyžaduje funkce, znamenají pomalejší dokončovací průchody a více kontroly.',
        'Další články se zabývají upínáním a strategií základen u dílů, které vyžadují více upnutí, procesy doplňujícími frézování a soustružení, jako je drátové a hloubicí elektroerozivní obrábění, a strategiemi pro titan, hořčík, keramiku a kalenou ocel, kde opotřebení nástroje a řízení tepla mění postup.',
        'Společným cílem je vyřešit tyto otázky v modelu CAD před uvolněním výkresu, dokud změna stojí málo, aby se díl snáze upínal, rychleji obráběl a jednodušeji kontroloval.',
      ],
    },
    'casting': {
      name: 'Tlakové lití a odlévání kovů',
      service: 'Všechny výrobní služby',
      intro: [
        'Odlévání kovů vyrábí díly blízké konečnému tvaru tak, že se roztavený kov nalévá nebo vstřikuje do formy. Vysokotlaké lití se hodí pro tenkostěnné díly z hliníku, zinku a hořčíku ve větších sériích. Lití do písku, přesné lití na vytavitelný model, lití do skořepinových forem a do kokil pokrývá větší díly, oceli a litiny i menší série. Každý proces má vlastní meze tloušťky stěny, úkosů, dosažitelných tolerancí, kvality povrchu a vnitřní pórovitosti.',
        'Toto téma vysvětluje, jak navrhovat odlitky, které se zcela zaplní a ztuhnou bez vad: rovnoměrné stěny, velkorysé rádiusy, žebra místo silných průřezů, předlité otvory rozumné hloubky a úkosy vhodné pro daný proces. Porovnává slitiny, jako jsou hliníkové slitiny A380 a A356 nebo zinkové slitiny Zamak, rozebírá realistické tolerance podle doporučení NADCA a zabývá se tepelným zpracováním, vakuovou impregnací pórovitých odlitků, rentgenovou a CT kontrolou, galvanickým pokovováním a lakováním.',
        'Jiné články se věnují vtokovým soustavám, přetokům a umístění dělicí roviny, tomu, kdy je nutné funkční plochy po odlití obrobit a jak pro to navrhnout předlité základny, a také množství, od kterého je odlévání levnější než CNC obrábění.',
        'Společným cílem je vyřešit tyto otázky před výrobou modelu nebo formy, protože změna hotového slévárenského nástroje je pomalá a drahá, zatímco změna v modelu CAD nestojí téměř nic.',
      ],
    },
    'sheet-metal': {
      name: 'Plech a svařované konstrukce',
      service: 'Obrábění plechu',
      intro: [
        'Plechové díly začínají jako ploché rozvinuté přístřihy, které se řežou laserem, vysekávají nebo řežou vodním paprskem a poté ohýbají, tvarují a spojují. Protože každý prvek vzniká z plechu konstantní tloušťky, platí jiná konstrukční pravidla než u obrábění: poloměr ohybu, přídavek na ohyb a vzdálenost otvorů a drážek od linie ohybu rozhodují, zda lze díl vytvarovat bez trhlin a deformací.',
        'Toto téma vysvětluje, jak počítat rozvinuté tvary pomocí K-faktoru, jak dimenzovat odlehčovací výřezy u ohybů a v rozích, jak směr válcování a stav materiálu ovlivňují nejmenší poloměr ohybu a jak kompenzovat odpružení nerezové oceli. Porovnává způsoby spojování, jako je bodové svařování, svařování TIG, clinching, nýtování a zalisovací matice, a ukazuje, jak naplánované pořadí svarů udrží deformace velkých sestav pod kontrolou.',
        'Další články se zabývají skříněmi a jejich těsněním, vzory větracích otvorů a žaluziemi, lemy a prolisy proti boulení, laserovým řezáním ve srovnání s vysekáváním a řezáním vodním paprskem, lisováním v postupových nástrojích pro větší série, tloušťkou práškového laku a sčítáním tolerancí přes více ohybů.',
        'Společným cílem je vyřešit tyto otázky před uvolněním rozvinu, aby se díl ohýbal podle výkresu, lícoval s navazujícími díly a při montáži nevyžadoval žádné úpravy.',
      ],
    },
    'injection-molding': {
      name: 'Formy a vstřikování plastů',
      service: 'Vstřikování plastů',
      intro: [
        'Při vstřikování se roztavený termoplast vtlačuje do uzavřené formy z oceli nebo hliníku, kde chladne a je vyhozen jako hotový díl. Forma je hlavní investicí, proto musí být díl navržen pro nástroj: rovnoměrná tloušťka stěny, úkosy na plochách rovnoběžných se směrem otevírání formy a rozumně umístěné vtokové ústí zabrání většině propadlin, deformací a viditelných stop toku.',
        'Články se zabývají pravidly pro návrh žeber, šroubových nálitků, západkových spojů a filmových závěsů, tím, jak se odformují zápichy a vnitřní závity pomocí čelistí, šikmých vyhazovačů, vyšroubovacích nebo skládacích jader, a vlivem polohy vtoku, rozváděcích kanálů a chladicích kanálů na kvalitu dílu a dobu cyklu. Porovnávají také prototypové a sériové formy, dvoudeskové a třídeskové formy, rodinné formy, přestřikování, zastřikování vložek a vícekomponentní vstřikování.',
        'Materiálová témata doplňují celkový obraz: sušení plastů citlivých na vlhkost, jako je polykarbonát, PBT a polyamid, podíl regranulátu, typy plněné skelným vláknem a jejich deformace, bioplasty, shoda barev mezi šaržemi a požadavky na čisté prostory a sledovatelnost při vstřikování zdravotnických výrobků.',
        'Společným cílem je vyřešit tyto otázky před obráběním oceli, protože úprava hotové formy stojí mnohem více než změna konstrukce dílu v modelu CAD.',
      ],
    },
    'materials-and-surfaces': {
      name: 'Materiály a povrchové inženýrství',
      service: 'Úprava povrchu',
      intro: [
        'Materiál a povrchová úprava se často volí pozdě, přestože rozhodují o pevnosti, hmotnosti, korozním chování, opotřebení a o tom, jak snadno lze díl vyrobit. Prvním krokem je porovnat jakosti podle normovaných vlastností, jako je mez pevnosti v tahu, tvrdost, hustota a tepelná vodivost. Druhým je ověřit, jak se materiál obrábí, tváří nebo vstřikuje a co tepelné zpracování nebo povlak udělá s jeho rozměry.',
        'Články v tomto tématu porovnávají běžné konstrukční kovy a plasty, například hliník 6061-T6 a 7075-T6, nerezovou ocel 304 a 316L, titan grade 2 a grade 5, mosaz C360, beryliový bronz, POM, polyamid, PEEK a polyethylen UHMW. Vysvětlují tepelná zpracování, jako je precipitační vytvrzování, nitridace, kryogenní zpracování a žíhání ke snížení pnutí.',
        'Povrchovým úpravám je věnována stejná pozornost: eloxování typu II a typu III, tvrdé eloxování a eloxování impregnované PTFE, pasivace, chemické niklování, zinkování a zinek-nikl, černění, chemické konverzní povlaky, tryskání a leštění. Každý článek popisuje kompromisy, uvádí příslušnou normu, pokud existuje, a vysvětluje vliv na tolerance a hotové rozměry.',
        'Společným cílem je úplná specifikace na výkresu: jakost materiálu, stav, povrchová úprava a odkaz na normu, aby bylo možné hotový díl podle ní zkontrolovat.',
      ],
    },
  },
};
