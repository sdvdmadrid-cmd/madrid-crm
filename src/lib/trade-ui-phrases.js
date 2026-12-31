/**
 * Calculator wording in Spanish and Polish, one phrase per line:
 * English | Spanish | Polish. Units in parentheses are listed separately.
 */
const UNITS = `
(ft)|(pies)|(stopy)
(in)|(pulg)|(cale)
($/hr)|($/hora)|($/godz.)
(LF)|(pies lineales)|(stopy biezace)
(tons)|(toneladas)|(tony)
(in OC)|(pulg entre centros)|(cale w osiach)
($)|($)|($)
(sq ft)|(pies cuadrados)|(stopy kw.)
($/CY)|($/yarda cubica)|($/jard szesc.)
($/LF)|($/pie lineal)|($/stopa biezaca)
($/ton)|($/tonelada)|($/tona)
($/sq ft)|($/pie cuadrado)|($/stopa kw.)
($/sq ft, labor included)|($/pie cuadrado, mano de obra incluida)|($/stopa kw., z robocizna)
(days)|(dias)|(dni)
($ each, labor included)|($ c/u, mano de obra incluida)|($ za szt., z robocizna)
($/day)|($/dia)|($/dzien)
(CY)|(yardas cubicas)|(jardy szesc.)
($ each)|($ c/u)|($ za szt.)
($/zone)|($/zona)|($/strefa)
($/visit)|($/visita)|($/wizyta)
($/visit, labor included)|($/visita, mano de obra incluida)|($/wizyta, z robocizna)
($/load)|($/carga)|($/ladunek)
(labor included)|(mano de obra incluida)|(z robocizna)
($/pane)|($/vidrio)|($/szyba)
(weeks)|(semanas)|(tygodnie)
($/week)|($/semana)|($/tydzien)
(outlets/switches)|(contactos/apagadores)|(gniazdka/wlaczniki)
(lbs)|(libras)|(funty)
($/lb)|($/libra)|($/funt)
($/set)|($/juego)|($/komplet)
($/LF, labor included)|($/pie lineal, mano de obra incluida)|($/stopa biezaca, z robocizna)
($/gal)|($/galon)|($/galon)
(sink/toilet/tub)|(lavabo/inodoro/tina)|(umywalka/toaleta/wanna)
($/square)|($/cuadro de 100 pies)|($/100 stop kw.)
(hours)|(horas)|(godziny)
(flights)|(tramos)|(biegi schodow)
($/flight)|($/tramo)|($/bieg schodow)
($ per 1,000 sq ft)|($ por 1,000 pies cuadrados)|($ za 1000 stop kw.)
($/app)|($/aplicacion)|($/zabieg)
($/CY, labor included)|($/yarda cubica, mano de obra incluida)|($/jard szesc., z robocizna)
(BF)|(pies tabla)|(stopy deskowe)
($/BF)|($/pie tabla)|($/stopa deskowa)
($/room)|($/cuarto)|($/pokoj)
($/flue)|($/tiro)|($/przewod)
($/dog)|($/perro)|($/pies)
($/walk)|($/paseo)|($/spacer)
($/night)|($/noche)|($/noc)
($/visit per elevator)|($/visita por elevador)|($/wizyta na winde)
(months)|(meses)|(miesiace)
($/month)|($/mes)|($/miesiac)
(sq yd)|(yardas cuadradas)|(jardy kw.)
($/sq yd)|($/yarda cuadrada)|($/jard kw.)
($/LF at 6 ft high)|($/pie lineal a 6 pies de alto)|($/stopa biezaca przy 6 stopach)
(%)|(%)|(%)
($/mile)|($/milla)|($/mila)
(gal)|(galones)|(galony)
($/load, labor included)|($/carga, mano de obra incluida)|($/ladunek, z robocizna)
($/event)|($/evento)|($/zdarzenie)
(12 CY / 14 ton)|(12 yd3 / 14 ton)|(12 yd3 / 14 ton)
(16 CY / 18 ton)|(16 yd3 / 18 ton)|(16 yd3 / 18 ton)
(20 CY / 22 ton)|(20 yd3 / 22 ton)|(20 yd3 / 22 ton)
(22 CY / 24 ton)|(22 yd3 / 24 ton)|(22 yd3 / 24 ton)
(20 CY / 23 ton)|(20 yd3 / 23 ton)|(20 yd3 / 23 ton)
(haul distance)|(distancia de acarreo)|(odleglosc przewozu)
(no tip fee)|(sin cargo de descarga)|(bez oplaty za zrzut)
(grid)|(cuadricula)|(siatka)
(5 gal)|(5 gal)|(5 gal)
`;

const PHRASES = `
#4 Rebar|Varilla #4|Pret zbrojeniowy #4
200A panel upgrade|Cambio a tablero de 200A|Wymiana tablicy na 200A
Add-on rates|Tarifas de complementos|Stawki dodatkow
Additional dog|Perro adicional|Dodatkowy pies
Adhesive bucket|Cubeta de adhesivo|Wiadro kleju
Adhesive buckets|Cubetas de adhesivo|Wiadra kleju
Adhesive tube|Tubo de adhesivo|Tuba kleju
Aeration|Aireacion|Aeracja
Affected area|Area afectada|Obszar zalania
After hours|Fuera de horario|Po godzinach
After-hours fee|Cargo fuera de horario|Oplata po godzinach
After-hours storm response|Respuesta a tormenta fuera de horario|Reakcja na burze po godzinach
After-hours storms|Tormentas fuera de horario|Burze po godzinach
After-hours surcharge|Recargo fuera de horario|Doplata po godzinach
After-hours visits|Visitas fuera de horario|Wizyty po godzinach
Aggregate base|Base de agregado|Podbudowa z kruszywa
Air mover|Ventilador de secado|Dmuchawa osuszajaca
Air mover rental|Renta de ventilador de secado|Wynajem dmuchawy
Air movers|Ventiladores de secado|Dmuchawy osuszajace
Airport & driver trips|Aeropuerto y viajes con chofer|Lotnisko i przejazdy z kierowca
Airport or driver trips|Viajes al aeropuerto o con chofer|Przejazdy na lotnisko lub z kierowca
Animal or nest removal|Retiro de animal o nido|Usuniecie zwierzecia lub gniazda
Annual safety inspection|Inspeccion anual de seguridad|Roczny przeglad bezpieczenstwa
Annual safety inspections|Inspecciones anuales de seguridad|Roczne przeglady bezpieczenstwa
Antimicrobial|Antimicrobiano|Srodek przeciwdrobnoustrojowy
Antimicrobial application|Aplicacion de antimicrobiano|Zastosowanie srodka przeciwdrobnoustrojowego
Appliance haul|Retiro de electrodomestico|Wywoz sprzetu AGD
Appliance haul-away|Retiro de electrodomesticos|Wywoz sprzetow AGD
Appliances|Electrodomesticos|Sprzety AGD
Appliances hauled away|Electrodomesticos retirados|Wywiezione sprzety AGD
Appliances to haul|Electrodomesticos a retirar|Sprzety AGD do wywozu
Appliances, mattresses & stairs|Electrodomesticos, colchones y escaleras|AGD, materace i schody
Approved dump / landfill|Vertedero autorizado|Zatwierdzone wysypisko
Architectural shingles|Tejas arquitectonicas|Gonty architektoniczne
Area rugs|Tapetes|Dywaniki
Asbestos or lead testing|Prueba de asbesto o plomo|Badanie na azbest lub olow
Asphalt|Asfalto|Asfalt
Asphalt edge|Borde de asfalto|Krawedz asfaltu
Asphalt edge / shoulder|Borde / hombro de asfalto|Krawedz / pobocze asfaltu
Asphalt millings|Asfalto fresado|Frez asfaltowy
Avg height|Altura promedio|Srednia wysokosc
Backer sheet|Hoja de tablero base|Plyta podkladowa
Backer, thinset & grout|Tablero base, thinset y lechada|Plyta, klej i fuga
Backflow|Contraflujo|Zawor antyskazeniowy
Backflow preventer|Preventor de contraflujo|Zawor antyskazeniowy
Backsplash|Salpicadero|Panel nad blatem
Backsplash, trim & dumpster|Salpicadero, moldura y contenedor|Panel nad blatem, listwy i kontener
Bag pack|Paquete de bolsas|Paczka workow
Bags, keys & feeding|Bolsas, llaves y alimento|Worki, klucze i karmienie
Bait station|Estacion de cebo|Stacja z przyneta
Bait stations|Estaciones de cebo|Stacje z przyneta
Base|Base|Podbudowa
Base & forms|Base y cimbra|Podbudowa i szalunek
Base gravel|Grava de base|Zwir na podbudowe
Base gravel & fabric|Grava de base y tela|Zwir i geowloknina
Base, tack, mill & edges|Base, liga, fresado y bordes|Podbudowa, skropienie, frezowanie i krawedzie
Bathroom|Bano|Lazienka
Bathroom cleaning|Limpieza de banos|Sprzatanie lazienek
Bathrooms|Banos|Lazienki
Battery|Bateria|Bateria
Bed bugs|Chinches|Pluskwy
Bed edging|Borde de jardineras|Obrzeza rabat
Bed weeding|Deshierbe de jardineras|Pielenie rabat
Bed weeding visits|Visitas de deshierbe|Wizyty pielenia
Bedroom / office|Recamara / oficina|Sypialnia / biuro
Bedroom / office cleaning|Limpieza de recamaras / oficinas|Sprzatanie sypialni / biur
Bedrooms / offices|Recamaras / oficinas|Sypialnie / biura
Belly dump|Volteo de descarga inferior|Wywrotka z dolnym zsypem
Belly dump haul|Acarreo con volteo de descarga inferior|Przewoz wywrotka z dolnym zsypem
Belt|Banda|Pasek
Blade|Hoja de sierra|Tarcza
Blocking|Refuerzos|Klocki usztywniajace
Blocking lumber|Madera para refuerzos|Drewno na klocki
Bores under walks or drives|Perforaciones bajo banquetas o entradas|Przewierty pod chodnikiem lub podjazdem
Boring under walks or drives|Perforacion bajo banquetas o entradas|Przewiert pod chodnikiem lub podjazdem
Bottom seal|Sello inferior|Uszczelka dolna
Bottom weather seal|Sello inferior contra clima|Dolna uszczelka
Box|Caja|Puszka
Breaker|Interruptor|Bezpiecznik
Brick & mortar repair|Reparacion de ladrillo y mortero|Naprawa cegly i zaprawy
Broadleaf weed control|Control de maleza|Zwalczanie chwastow
Build-out|Construccion|Wykonczenie
Built-in shelving|Estantes empotrados|Zabudowa z polkami
Built-ins & cabinets|Muebles empotrados y gabinetes|Zabudowy i szafki
Bulb|Foco|Zarowka
Cab / pit lamps|Lamparas de cabina / foso|Lampy kabiny / podszybia
Cabinet doors & drawers painted|Puertas y cajones de gabinete pintados|Malowane fronty i szuflady
Cabinet painting|Pintura de gabinetes|Malowanie szafek
Cabinet supply|Suministro de gabinetes|Dostawa szafek
Cabinets|Gabinetes|Szafki
Cabinets hung|Gabinetes colgados|Zawieszone szafki
Cable / brace|Cable / soporte|Lina / wzmocnienie
Cable pair|Par de cables|Para linek
Cables / braces|Cables / soportes|Liny / wzmocnienia
Callback|Regreso por falla|Ponowne wezwanie
Callback / trouble call|Regreso / llamada por falla|Ponowne wezwanie / awaria
Callback visits|Visitas por falla|Wizyty awaryjne
Callbacks & wear parts|Fallas y piezas de desgaste|Awarie i czesci zuzywalne
Camera inspection|Inspeccion con camara|Inspekcja kamera
Cap|Tapa|Czapa
Car keys|Llaves de auto|Klucze samochodowe
Car keys or fobs|Llaves o controles de auto|Klucze lub piloty samochodowe
Carpenter|Carpintero|Stolarz
Carpentry scope|Alcance de carpinteria|Zakres stolarski
Carpet area|Area de alfombra|Powierzchnia dywanu
Carpet cleaning|Limpieza de alfombra|Pranie dywanu
Carpet cleaning by room|Limpieza de alfombra por cuarto|Pranie dywanu za pokoj
Carpet protector|Protector de alfombra|Impregnat do dywanu
Cartridge|Cartucho|Wklad
Casing / base trim|Marcos / zoclos|Opaski / listwy
Cat & small-pet visits|Visitas a gatos y mascotas pequenas|Wizyty u kotow i malych zwierzat
Cat or small-pet visits|Visitas a gato o mascota pequena|Wizyty u kota lub malego zwierzecia
Caulk|Sellador|Uszczelniacz
Caulk / sealant|Sellador|Uszczelniacz
Caulk / sealant tubes|Tubos de sellador|Tuby uszczelniacza
Caulk tube|Tubo de sellador|Tuba uszczelniacza
Caulk tubes|Tubos de sellador|Tuby uszczelniacza
Caulk, hardware & patch|Sellador, herrajes y resane|Uszczelniacz, okucia i latanie
Ceiling area|Area de techo interior|Powierzchnia sufitu
Ceiling fans|Ventiladores de techo|Wentylatory sufitowe
Cement backer board|Tablero de cemento|Plyta cementowa
Cement board sheets|Hojas de tablero de cemento|Arkusze plyty cementowej
Change-of-plane sealant|Sellador de esquinas|Uszczelniacz naroznikow
Check valve|Valvula check|Zawor zwrotny
Check valves|Valvulas check|Zawory zwrotne
Chemical kit|Kit de quimicos|Zestaw chemii
Chemical rates|Tarifas de quimicos|Stawki chemii
Chimney cap|Tapa de chimenea|Czapa kominowa
Chimney flashing|Tapajuntas de chimenea|Obrobka komina
Chimney flashing kits|Kits de tapajuntas de chimenea|Zestawy obrobki komina
Chimney sweep|Limpieza de chimenea|Czyszczenie komina
Chip & haul|Astillado y retiro|Rozdrabnianie i wywoz
Chip & haul debris|Astillado y retiro de ramas|Rozdrabnianie i wywoz galezi
Chip haul loads|Cargas de ramas|Ladunki zrebkow
Chlorinate|Clorar|Chlorowanie
Chlorinate & flush|Clorar y enjuagar|Chlorowanie i plukanie
Circuit breakers|Interruptores|Bezpieczniki
Circuits & devices|Circuitos y dispositivos|Obwody i osprzet
Clay|Arcilla|Glina
Cleaning rates|Tarifas de limpieza|Stawki sprzatania
Cleaning visits|Visitas de limpieza|Wizyty sprzatania
Cleanup, trimming & haul-away|Limpieza, poda y retiro|Porzadki, przycinanie i wywoz
Climb & cut hours|Horas de trepa y corte|Godziny wspinania i ciecia
Climbers|Trepadores|Wspinacze
Coil nail boxes|Cajas de clavos en rollo|Pudelka gwozdzi w zwoju
Coil roofing nails|Clavos para techo en rollo|Gwozdzie dachowe w zwoju
Commercial restock|Reabastecimiento comercial|Uzupelnianie w firmach
Compacted gravel base|Base de grava compactada|Zageszczona podbudowa zwirowa
Compaction|Compactacion|Zageszczanie
Concierge|Conserje|Konsjerz
Concierge visit time|Tiempo de visita de conserje|Czas wizyty konsjerza
Concierge visits|Visitas de conserje|Wizyty konsjerza
Concrete|Concreto|Beton
Concrete & dirt|Concreto y tierra|Beton i ziemia
Concrete & paver sealing|Sellado de concreto y adoquin|Impregnacja betonu i kostki
Concrete bag|Bolsa de concreto|Worek betonu
Concrete bags per post|Bolsas de concreto por poste|Worki betonu na slupek
Concrete or dirt load surcharge|Recargo por carga de concreto o tierra|Doplata za ladunek betonu lub ziemi
Concrete or paver sealing|Sellado de concreto o adoquin|Impregnacja betonu lub kostki
Concrete pump|Bomba de concreto|Pompa do betonu
Concrete rubble|Escombro de concreto|Gruz betonowy
Concrete sealer|Sellador de concreto|Impregnat do betonu
Concrete slab removal|Retiro de losa de concreto|Usuniecie plyty betonowej
Condensate|Condensado|Skropliny
Condensate drain|Drenaje de condensado|Odplyw skroplin
Condensate line|Linea de condensado|Przewod skroplin
Condenser pad|Base de condensador|Podstawa skraplacza
Conduit|Tubo conduit|Rura elektryczna
Construction adhesive|Adhesivo de construccion|Klej montazowy
Construction adhesive tubes|Tubos de adhesivo de construccion|Tuby kleju montazowego
Construction dumpster|Contenedor de obra|Kontener budowlany
Containment kit|Kit de contencion|Zestaw izolacji
Containment kits|Kits de contencion|Zestawy izolacji
Containment poly / zippers|Plastico de contencion / cierres|Folia ochronna / zamki
Control joints|Juntas de control|Dylatacje
Controller|Controlador|Sterownik
Core aeration|Aireacion de cesped|Aeracja trawnika
Corner bead|Esquinero|Naroznik
Countertops|Cubiertas|Blaty
Cover clean|Limpieza de cubierta|Czyszczenie pokrywy
Crack filling|Relleno de grietas|Wypelnianie pekniec
Crane or bucket truck|Grua o camion canasta|Dzwig lub podnosnik koszowy
Crew|Cuadrilla|Ekipa
Crew labor|Mano de obra de cuadrilla|Robocizna ekipy
Crown|Moldura de corona|Listwa sufitowa
Crown / specialty trim|Moldura de corona / especial|Listwa sufitowa / ozdobna
Crown prune / thin|Poda / aclareo de copa|Przycinanie korony
Crown repair|Reparacion de corona|Naprawa czapy komina
Cubic yard|Yarda cubica|Jard szescienny
Cubic yards|Yardas cubicas|Jardy szescienne
Curing compound|Curador de concreto|Srodek do pielegnacji betonu
Cut, fill & haul|Corte, relleno y acarreo|Wykop, nasyp i wywoz
Damper|Compuerta|Szyber
Dampers|Compuertas|Szybry
Deadbolt|Cerrojo|Zasuwa
Deadbolts|Cerrojos|Zasuwy
Deadbolts to install|Cerrojos a instalar|Zasuwy do montazu
Debris|Escombro|Gruz
Debris haul & disposal|Acarreo y disposicion de escombro|Wywoz i utylizacja gruzu
Debris haul-away|Retiro de escombro|Wywoz gruzu
Debris haul-away loads|Cargas de escombro|Ladunki gruzu
Debris to haul|Escombro a retirar|Gruz do wywozu
Deck|Deck|Taras
Deck or fence stain|Tinte de deck o cerca|Bejca na taras lub ogrodzenie
Deck or porch|Deck o porche|Taras lub ganek
Deck or porch boards|Tablas de deck o porche|Deski tarasu lub ganku
Deck wash|Lavado de deck|Mycie tarasu
Decorative finish & sealer|Acabado decorativo y sellador|Wykonczenie dekoracyjne i impregnat
Decorative stone|Piedra decorativa|Kamien ozdobny
Deep clean add-on|Complemento de limpieza profunda|Dodatek gruntownego sprzatania
Dehumidifier|Deshumidificador|Osuszacz
Dehumidifier rental|Renta de deshumidificador|Wynajem osuszacza
Dehumidifiers|Deshumidificadores|Osuszacze
Demo & disposal|Demolicion y disposicion|Rozbiorka i utylizacja
Demo area|Area de demolicion|Obszar rozbiorki
Demo crew|Cuadrilla de demolicion|Ekipa rozbiorkowa
Demo saw blades|Hojas de sierra para demolicion|Tarcze do rozbiorki
Demo size|Tamano de demolicion|Zakres rozbiorki
Demolition|Demolicion|Rozbiorka
Demolition & haul|Demolicion y acarreo|Rozbiorka i wywoz
Demolition & tear-out|Demolicion y desmonte|Rozbiorka i demontaz
Demolition dumpster|Contenedor de demolicion|Kontener na rozbiorke
Demolition permit|Permiso de demolicion|Pozwolenie na rozbiorke
Demolition rates|Tarifas de demolicion|Stawki rozbiorki
Demolition saw blades|Hojas de sierra para demolicion|Tarcze do rozbiorki
Deodorizer|Desodorizante|Odswiezacz
Detector|Detector|Czujnik
Detector batteries|Baterias de detector|Baterie do czujnikow
Detergent|Detergente|Detergent
Detergent & plant protection|Detergente y proteccion de plantas|Detergent i ochrona roslin
Device|Dispositivo|Osprzet
Device / junction boxes|Cajas de dispositivo / conexion|Puszki osprzetowe / laczeniowe
Devices|Dispositivos|Osprzet
Dewater|Desague|Odwodnienie
Dewater hours|Horas de desague|Godziny odwadniania
Dewatering|Desague|Odwodnienie
Diagnostic|Diagnostico|Diagnostyka
Digging|Excavacion|Kopanie
Digging permit & utility locate|Permiso de excavacion y ubicacion de servicios|Pozwolenie na wykop i lokalizacja mediow
Dirt|Tierra|Ziemia
Dirt to dig|Tierra a excavar|Ziemia do wykopania
Disconnect|Desconectador|Rozlacznik
Disconnects|Desconectadores|Rozlaczniki
Disposal fee|Cargo de disposicion|Oplata za utylizacje
Dog bath|Bano de perro|Kapiel psa
Dog baths|Banos de perro|Kapiele psow
Dogs|Perros|Psy
Donation drop-off|Entrega de donacion|Dostarczenie darowizny
Door & strike repair|Reparacion de puerta y contrachapa|Naprawa drzwi i zaczepu
Door hardware|Herrajes de puerta|Okucia drzwiowe
Door hardware sets|Juegos de herrajes de puerta|Zestawy okuc drzwiowych
Door operator repair|Reparacion de operador de puerta|Naprawa napedu drzwi
Door operator repairs|Reparaciones de operador de puerta|Naprawy napedu drzwi
Door paint|Pintura de puerta|Malowanie drzwi
Door painting|Pintura de puertas|Malowanie drzwi
Door panels|Paneles de puerta|Panele bramy
Door panels replaced|Paneles de puerta reemplazados|Wymienione panele bramy
Door rollers / gibs|Rodillos / guias de puerta|Rolki / prowadniki drzwi
Door seals / gaskets|Sellos / empaques de puerta|Uszczelki drzwi
Door service|Servicio de puerta|Serwis bramy
Door slab + jamb|Puerta y marco|Skrzydlo i oscieznica
Door slabs & jambs|Puertas y marcos|Skrzydla i oscieznice
Door tech|Tecnico de puertas|Technik bram
Doors|Puertas|Drzwi
Doors & windows|Puertas y ventanas|Drzwi i okna
Doors or strikes repaired|Puertas o contrachapas reparadas|Naprawione drzwi lub zaczepy
Doors serviced|Puertas atendidas|Serwisowane bramy
Doors to hang|Puertas a colgar|Drzwi do zawieszenia
Doors to paint|Puertas a pintar|Drzwi do malowania
Downspouts|Bajantes|Rury spustowe
Drain|Drenaje|Odplyw
Drain / vent pipe|Tuberia de drenaje / ventilacion|Rura odplywowa / wentylacyjna
Drain camera|Camara de drenaje|Kamera do odplywow
Drain camera inspection|Inspeccion de drenaje con camara|Inspekcja odplywu kamera
Drain cleaning|Limpieza de drenaje|Czyszczenie odplywow
Drain pump|Bomba de desague|Pompa odplywowa
Drain pumps|Bombas de desague|Pompy odplywowe
Drains & catch basins|Drenajes y registros|Odplywy i studzienki
Drains cleaned|Drenajes limpiados|Oczyszczone odplywy
Drains or catch basins|Drenajes o registros|Odplywy lub studzienki
Drip edge|Goteron|Okapnik
Drip edge metal|Goteron metalico|Okapnik metalowy
Drip zones|Zonas de goteo|Strefy kroplowe
Drive / walk|Entrada / banqueta|Podjazd / chodnik
Drive & walk wash|Lavado de entrada y banqueta|Mycie podjazdu i chodnika
Drive belts|Bandas de transmision|Paski napedowe
Drive gate|Porton de entrada|Brama wjazdowa
Drive gates|Portones de entrada|Bramy wjazdowe
Driver labor|Mano de obra de chofer|Robocizna kierowcy
Driveway markers|Marcadores de entrada|Znaczniki podjazdu
Drop pipe|Tuberia de bajada|Rura opuszczana
Dryer vent cleaning|Limpieza de ducto de secadora|Czyszczenie wylotu suszarki
Dryer vents cleaned|Ductos de secadora limpiados|Oczyszczone wyloty suszarki
Drying days|Dias de secado|Dni osuszania
Drying job|Trabajo de secado|Osuszanie
Drywall & paint|Tablaroca y pintura|Plyty g-k i malowanie
Drywall put-back|Reposicion de tablaroca|Odtworzenie plyt g-k
Drywall screw boxes|Cajas de tornillos para tablaroca|Pudelka wkretow do plyt g-k
Drywall sheets|Hojas de tablaroca|Plyty g-k
Duct|Ducto|Kanal
Duct modifications|Modificacion de ductos|Przerobka kanalow
Duct rework|Modificacion de ductos|Przerobka kanalow
Duct vents cleaned|Rejillas de ductos limpiadas|Oczyszczone kratki kanalow
Dump / haul fees|Cargos de vertedero / acarreo|Oplaty za wysypisko / wywoz
Dump / tipping|Descarga en vertedero|Zrzut na wysypisku
Dump / tipping fees|Cargos de vertedero|Oplaty za wysypisko
Dump site|Sitio de descarga|Miejsce zrzutu
Dumpster|Contenedor|Kontener
Dumpster & permits|Contenedor y permisos|Kontener i pozwolenia
Dumpsters|Contenedores|Kontenery
Duplicate keys|Copias de llaves|Duplikaty kluczy
Duration|Duracion|Czas trwania
Dust control & blades|Control de polvo y hojas de sierra|Ochrona przed pylem i tarcze
Dust control & floor protection|Control de polvo y proteccion de pisos|Ochrona przed pylem i podlog
Dust control kit|Kit de control de polvo|Zestaw ochrony przed pylem
Dust protection & temp barriers|Proteccion contra polvo y barreras temporales|Ochrona przed pylem i przegrody
Dust protection kit|Kit de proteccion contra polvo|Zestaw ochrony przed pylem
DWV drain / vent pipe|Tuberia de drenaje y ventilacion|Rura kanalizacyjna i wentylacyjna
DWV pipe|Tuberia de drenaje|Rura kanalizacyjna
Each story above the first|Cada piso arriba del primero|Kazde pietro powyzej parteru
Edge|Borde|Krawedz
Edging|Bordeado|Obrzeza
Electrical disconnect|Desconectador electrico|Rozlacznik elektryczny
Electrical permit & inspection|Permiso e inspeccion electrica|Pozwolenie i odbior elektryczny
Electrical sub|Subcontratista electrico|Podwykonawca elektryk
Electrical, plumbing & HVAC subs|Subcontratistas: electricidad, plomeria y clima|Podwykonawcy: elektryk, hydraulik i HVAC
Elevator tech|Tecnico de elevadores|Technik wind
Elevators|Elevadores|Windy
Emergency call|Llamada de emergencia|Wezwanie awaryjne
Emergency phone monitoring|Monitoreo de telefono de emergencia|Monitoring telefonu alarmowego
Empty return mile|Milla de regreso vacio|Mila pustego powrotu
EMT / conduit|Tubo EMT / conduit|Rura EMT / elektryczna
Entry points sealed|Puntos de entrada sellados|Uszczelnione otwory
Equipment|Equipo|Sprzet
Equipment move-in|Traslado de maquinaria|Dowoz sprzetu
Equipment rates|Tarifas de equipo|Stawki sprzetu
Errand / supply allowance|Partida para mandados / suministros|Budzet na sprawunki / materialy
Errands & mileage|Mandados y millaje|Sprawunki i kilometrowka
EV charger or 240V circuit|Cargador de auto o circuito de 240V|Ladowarka EV lub obwod 240V
Event or party setup|Montaje de evento o fiesta|Przygotowanie imprezy
Excavator / machine hours|Horas de excavadora / maquina|Godziny koparki / maszyny
Excavator / machine time|Tiempo de excavadora / maquina|Praca koparki / maszyny
Excavator load-out|Carga con excavadora|Zaladunek koparka
Expansion joint|Junta de expansion|Szczelina dylatacyjna
Exterior area|Area exterior|Powierzchnia zewnetrzna
Exterior elevations|Fachadas exteriores|Elewacje zewnetrzne
Exterior finish paint|Pintura exterior de acabado|Farba nawierzchniowa zewnetrzna
Exterior perimeter|Perimetro exterior|Obwod zewnetrzny
Exterior perimeter & bait|Perimetro exterior y cebo|Obwod zewnetrzny i przyneta
Exterior perimeter treatment|Tratamiento del perimetro exterior|Oprysk obwodu zewnetrznego
Extra crew hours|Horas extra de cuadrilla|Dodatkowe godziny ekipy
Extra dump fee|Cargo extra de vertedero|Dodatkowa oplata za wysypisko
Extra dump loads|Viajes extra al vertedero|Dodatkowe kursy na wysypisko
Extra dumpster|Contenedor extra|Dodatkowy kontener
Extra dumpsters|Contenedores extra|Dodatkowe kontenery
Extra labor hours|Horas extra de mano de obra|Dodatkowe godziny robocizny
Fabric|Tela|Tkanina
Fastener box|Caja de fijaciones|Pudelko lacznikow
Fastener boxes|Cajas de fijaciones|Pudelka lacznikow
Fasteners & hardware kit|Kit de fijaciones y herrajes|Zestaw lacznikow i okuc
Fasteners/hardware kit|Kit de fijaciones/herrajes|Zestaw lacznikow/okuc
Faucet, light & fan swaps|Cambio de llaves, luces y ventiladores|Wymiana baterii, lamp i wentylatorow
Faucets, lights or fans swapped|Llaves, luces o ventiladores cambiados|Wymienione baterie, lampy lub wentylatory
Feed / water|Alimento / agua|Karmienie / woda
Feed / water add-on|Complemento de alimento / agua|Dodatek karmienia / wody
Feed / water add-on visits|Visitas con alimento / agua|Wizyty z karmieniem / woda
Fence|Cerca|Ogrodzenie
Fence crew|Cuadrilla de cercas|Ekipa ogrodzeniowa
Fence height|Altura de cerca|Wysokosc ogrodzenia
Fence panels / pickets|Paneles / tablas de cerca|Panele / sztachety
Fence permit & utility locate|Permiso de cerca y ubicacion de servicios|Pozwolenie na ogrodzenie i lokalizacja mediow
Fence run|Tramo de cerca|Dlugosc ogrodzenia
Fence stain or sealer|Tinte o sellador de cerca|Bejca lub impregnat ogrodzenia
Fence wash|Lavado de cerca|Mycie ogrodzenia
Fertilizer|Fertilizante|Nawoz
Fertilizer applications|Aplicaciones de fertilizante|Zabiegi nawozenia
Fill|Relleno|Nasyp
Filter|Filtro|Filtr
Filter cartridge|Cartucho de filtro|Wklad filtra
Filters|Filtros|Filtry
Filters, lamps & supplies|Filtros, lamparas y suministros|Filtry, lampy i materialy
Final cleaning|Limpieza final|Sprzatanie koncowe
Finish coats|Capas de acabado|Warstwy nawierzchniowe
Finish grading|Nivelacion final|Wyrownanie koncowe
Finish paint|Pintura de acabado|Farba nawierzchniowa
Finish trim|Moldura de acabado|Listwy wykonczeniowe
Fittings / glue kit|Kit de conexiones / pegamento|Zestaw zlaczek / kleju
Fixture avg|Promedio por mueble de bano|Srednia cena armatury
Fixtures|Muebles de bano y llaves|Armatura
Flashing|Tapajuntas|Obrobka blacharska
Flashing & dampers|Tapajuntas y compuertas|Obrobka i szybry
Flat price per storm|Precio fijo por tormenta|Stala cena za burze
Flat price per visit|Precio fijo por visita|Stala cena za wizyte
Flat-price repairs|Reparaciones a precio fijo|Naprawy w stalej cenie
Flat-price tasks|Tareas a precio fijo|Zadania w stalej cenie
Flatwork|Losas y banquetas|Nawierzchnie
Flatwork wash|Lavado de losas y banquetas|Mycie nawierzchni
Floor / dust protection|Proteccion de piso / polvo|Ochrona podlog / przed pylem
Floor area|Area de piso|Powierzchnia podlogi
Floor leveling|Nivelacion de piso|Poziomowanie podlogi
Floor prep|Preparacion de piso|Przygotowanie podlogi
Floor prep / leveling|Preparacion / nivelacion de piso|Przygotowanie / poziomowanie podlogi
Flooring|Piso|Podloga
Flooring adhesive|Adhesivo para piso|Klej do podlog
Flooring material|Material de piso|Material podlogowy
Flues to sweep|Tiros a limpiar|Przewody do czyszczenia
Follow-up monitor visit|Visita de seguimiento|Wizyta kontrolna
Follow-up monitor visits|Visitas de seguimiento|Wizyty kontrolne
Follow-up visits|Visitas de seguimiento|Wizyty kontrolne
Form lumber|Madera de cimbra|Drewno szalunkowe
Form lumber & stakes|Madera de cimbra y estacas|Drewno szalunkowe i paliki
Framing lumber|Madera de estructura|Drewno konstrukcyjne
Fridge clean|Limpieza de refrigerador|Czyszczenie lodowki
Fuel surcharge|Recargo de combustible|Doplata paliwowa
Fuel, permits, overweight, tarping|Combustible, permisos, sobrepeso y lona|Paliwo, pozwolenia, nadwaga i plandeka
Full-load test|Prueba a carga completa|Proba pelnego obciazenia
Full-load tests|Pruebas a carga completa|Proby pelnego obciazenia
Furnace|Calefaccion central|Piec
Furniture move|Movimiento de mueble|Przesuniecie mebla
Furniture moves|Movimiento de muebles|Przesuniecia mebli
Furniture moving|Movimiento de muebles|Przenoszenie mebli
Furniture pieces assembled|Muebles armados|Zlozone meble
Garage door opener|Abridor de puerta de garaje|Naped bramy garazowej
Garage, basement or estate cleanout|Vaciado de garaje, sotano o casa|Oproznienie garazu, piwnicy lub domu
Garbage disposals|Trituradores de basura|Mlynki do odpadow
Gas line|Linea de gas|Instalacja gazowa
Gate|Puerta de cerca|Furtka
Gate hinge kits|Kits de bisagras de puerta|Zestawy zawiasow furtki
Gates|Puertas de cerca|Furtki
GC labor|Mano de obra del contratista|Robocizna wykonawcy
General cleaning|Limpieza general|Sprzatanie ogolne
Geotextile|Geotextil|Geowloknina
Geotextile fabric|Tela geotextil|Geowloknina
GFCI / AFCI devices|Dispositivos GFCI / AFCI|Osprzet GFCI / AFCI
GFCI, detectors & conduit|GFCI, detectores y conduit|GFCI, czujniki i rury
GFCI/AFCI|GFCI/AFCI|GFCI/AFCI
Glue board|Trampa adhesiva|Pulapka lepowa
Glue boards / monitors|Trampas adhesivas / monitores|Pulapki lepowe / monitory
Granular fertilizer|Fertilizante granulado|Nawoz granulowany
Gravel|Grava|Zwir
Gravel base|Base de grava|Podbudowa zwirowa
Gravel by cubic yard|Grava por yarda cubica|Zwir na jardy szescienne
Gravel by ton|Grava por tonelada|Zwir na tony
Green pool cleanup|Recuperacion de alberca verde|Czyszczenie zielonego basenu
Grocery / pickup stops|Paradas de super / recoleccion|Postoje na zakupy / odbior
Ground crew hours|Horas de cuadrilla en tierra|Godziny ekipy naziemnej
Ground men|Hombres en tierra|Pracownicy naziemni
Grounds & lawn|Jardines y cesped|Teren i trawnik
Grounds & lawn visits|Visitas de jardines y cesped|Wizyty na terenie i trawniku
Grout|Lechada|Fuga
Grout bag|Bolsa de lechada|Worek fugi
Grout bags|Bolsas de lechada|Worki fugi
Grout sealing|Sellado de lechada|Impregnacja fug
Gutter cleaning|Limpieza de canaletas|Czyszczenie rynien
Gutters|Canaletas|Rynny
Gutters & downspouts|Canaletas y bajantes|Rynny i rury spustowe
Hard-edge sidewalks & beds|Bordeado de banquetas y jardineras|Obrzeza chodnikow i rabat
Hard-water|Agua dura|Twarda woda
Hard-water panes|Vidrios con sarro|Szyby z kamieniem
Hard-water stain removal|Remocion de sarro|Usuwanie kamienia
Hard-water stains|Manchas de sarro|Plamy z twardej wody
Hardware rates|Tarifas de herrajes|Stawki okuc
Hardwood mulch|Mulch de madera|Kora drzewna
Hardwood sanding & refinish|Lijado y acabado de duela|Cyklinowanie i lakierowanie
Haul|Acarreo|Wywoz
Haul & disposal|Acarreo y disposicion|Wywoz i utylizacja
Haul away|Retiro|Wywoz
Haul away failed unit|Retiro de equipo danado|Wywoz zepsutego sprzetu
Haul permits|Permisos de acarreo|Pozwolenia przewozowe
Haul rates|Tarifas de acarreo|Stawki przewozu
Haul snow|Retiro de nieve|Wywoz sniegu
Haul snow off-site|Retiro de nieve fuera del sitio|Wywoz sniegu poza teren
Haul-off loads|Cargas a retirar|Ladunki do wywozu
Hauling|Acarreo|Przewoz
Head|Aspersor|Zraszacz
Head & valve repairs|Reparacion de aspersores y valvulas|Naprawa zraszaczy i zaworow
Heads or valves repaired|Aspersores o valvulas reparados|Naprawione zraszacze lub zawory
Heated floor|Piso con calefaccion|Podloga ogrzewana
Heavy creosote|Creosota pesada|Gruba warstwa kreozotu
Heavy creosote treatment|Tratamiento de creosota pesada|Usuwanie grubego kreozotu
Hedge / shrub trim hours|Horas de poda de setos / arbustos|Godziny przycinania zywoplotu
Hinge kit|Kit de bisagras|Zestaw zawiasow
Hinges / hardware kit|Kit de bisagras / herrajes|Zestaw zawiasow / okuc
Hinges & locksets kit|Kit de bisagras y chapas|Zestaw zawiasow i zamkow
Home / office size|Tamano de casa / oficina|Wielkosc domu / biura
Hoses, cords & fittings|Mangueras, cables y conexiones|Weze, przewody i zlaczki
Hot tub / spa service|Servicio de jacuzzi / spa|Serwis jacuzzi / spa
Hot tub / spa visits|Visitas de jacuzzi / spa|Wizyty przy jacuzzi / spa
Hot tub visits|Visitas de jacuzzi|Wizyty przy jacuzzi
Hot-mix asphalt|Asfalto en caliente|Asfalt na goraco
Hot-water extraction|Extraccion con agua caliente|Ekstrakcja goraca woda
Hour|Hora|Godzina
Hourly crew|Cuadrilla por hora|Ekipa na godziny
Hourly truck + driver|Camion y chofer por hora|Ciezarowka z kierowca na godziny
Hourly truck, wait, night / weekend|Camion por hora, espera, noche / fin de semana|Ciezarowka na godziny, postoj, noc / weekend
Hours per visit|Horas por visita|Godziny na wizyte
House / siding|Casa / revestimiento|Dom / elewacja
House checks & mail|Revision de casa y correo|Kontrola domu i poczta
House wash|Lavado de casa|Mycie domu
House-wash detergent|Detergente para lavado de casa|Detergent do mycia domu
HVAC filters|Filtros de HVAC|Filtry HVAC
HVAC permit|Permiso de HVAC|Pozwolenie HVAC
HVAC sub|Subcontratista de HVAC|Podwykonawca HVAC
Ice & water roll|Rollo de barrera contra hielo|Rolka membrany przeciwlodowej
Ice & water rolls|Rollos de barrera contra hielo|Rolki membrany przeciwlodowej
Ice & water shield|Barrera contra hielo y agua|Membrana przeciwlodowa
Ice barrier, flashing & nails|Barrera contra hielo, tapajuntas y clavos|Membrana, obrobka i gwozdzie
Ice melt|Derretidor de hielo|Srodek do topienia lodu
Ice melt & sand|Derretidor de hielo y arena|Srodek do lodu i piasek
Ice melt bags|Bolsas de derretidor de hielo|Worki srodka do lodu
Inspection|Inspeccion|Inspekcja
Inspection & water test|Inspeccion y prueba de agua|Inspekcja i badanie wody
Installer|Instalador|Monter
Insulation|Aislamiento|Izolacja
Interior / exterior pane clean|Limpieza de vidrio interior / exterior|Mycie szyb od wewnatrz / zewnatrz
Interior doors|Puertas interiores|Drzwi wewnetrzne
Interior glass|Vidrios interiores|Szyby od wewnatrz
Interior glass panes|Vidrios interiores|Szyby od wewnatrz
Interior glass wipe|Limpieza de vidrios interiores|Przecieranie szyb od wewnatrz
Interior paint|Pintura interior|Malowanie wnetrz
Interior primer|Primer interior|Grunt wewnetrzny
Interior trim|Moldura interior|Listwy wewnetrzne
Irrigation control wire|Cable de control de riego|Przewod sterujacy nawadnianiem
Irrigation controller|Controlador de riego|Sterownik nawadniania
Irrigation tech|Tecnico de riego|Technik nawadniania
Irrigation wire|Cable de riego|Przewod nawadniania
Irrigation zone install|Instalacion de zona de riego|Montaz strefy nawadniania
Irrigation zones|Zonas de riego|Strefy nawadniania
Job rates|Tarifas del trabajo|Stawki prac
Jobsite stockpile|Acopio en obra|Halda na budowie
Joint compound|Pasta para juntas|Masa szpachlowa
Joints & cure|Juntas y curado|Dylatacje i pielegnacja
Junk haul & disposal|Retiro y disposicion de basura|Wywoz i utylizacja rupieci
Key copy|Copia de llave|Kopia klucza
Key pickup / lockbox|Recoleccion de llave / caja de llaves|Odbior klucza / skrytka
Kitchen deep clean|Limpieza profunda de cocina|Gruntowne sprzatanie kuchni
Kitchen or bath|Cocina o bano|Kuchnia lub lazienka
Kitchen or bath allowance|Partida para cocina o bano|Budzet na kuchnie lub lazienke
Labor|Mano de obra|Robocizna
Labor — climb & cut|Mano de obra: trepa y corte|Robocizna: wspinanie i ciecie
Labor — ground crew|Mano de obra: cuadrilla en tierra|Robocizna: ekipa naziemna
Labor — handyman service|Mano de obra: servicio de handyman|Robocizna: zlota raczka
Labor — hedge & shrub trim|Mano de obra: poda de setos y arbustos|Robocizna: przycinanie zywoplotu
Labor — hourly truck + driver|Mano de obra: camion y chofer por hora|Robocizna: ciezarowka z kierowca na godziny
Labor — property maintenance visit|Mano de obra: visita de mantenimiento|Robocizna: wizyta konserwacyjna
Labor — repair & test|Mano de obra: reparacion y prueba|Robocizna: naprawa i test
Labor — travel time|Mano de obra: tiempo de viaje|Robocizna: czas dojazdu
Labor — wait time|Mano de obra: tiempo de espera|Robocizna: czas postoju
Labor hours|Horas de mano de obra|Godziny robocizny
Lamp|Lampara|Lampa
Lamps / bulbs|Lamparas / focos|Lampy / zarowki
Landfill / disposal fees|Cargos de vertedero|Oplaty za wysypisko
Landscape drain|Drenaje de jardin|Drenaz ogrodu
Landscape fabric roll|Rollo de tela para jardin|Rolka agrowlokniny
Landscape fabric rolls|Rollos de tela para jardin|Rolki agrowlokniny
Landscape job|Trabajo de jardineria|Prace ogrodowe
Landscape lighting fixtures|Luminarias de jardin|Lampy ogrodowe
Latch|Pestillo|Zatrzask
Latches|Pestillos|Zatrzaski
Lateral / main pipe|Tuberia lateral / principal|Rura boczna / glowna
Laundry & linens|Lavanderia y blancos|Pranie i posciel
Laundry loads|Cargas de lavanderia|Wsady prania
Lawn area|Area de cesped|Powierzchnia trawnika
Lawn mowing|Corte de cesped|Koszenie trawnika
Lawn mowing & edging|Corte y bordeado de cesped|Koszenie i obrzeza trawnika
Lawn size|Tamano del cesped|Wielkosc trawnika
Leaf cleanup|Limpieza de hojas|Sprzatanie lisci
Leaf cleanup & haul|Limpieza y retiro de hojas|Sprzatanie i wywoz lisci
Leaf cleanup visits|Visitas de limpieza de hojas|Wizyty sprzatania lisci
Leak & shingle repair|Reparacion de goteras y tejas|Naprawa przeciekow i gontow
Leak check|Revision de fugas|Kontrola szczelnosci
Leak or shingle repairs|Reparaciones de goteras o tejas|Naprawy przeciekow lub gontow
Leaves & hedges|Hojas y setos|Liscie i zywoploty
Length|Largo|Dlugosc
Level 1 chimney inspection|Inspeccion de chimenea nivel 1|Inspekcja komina poziom 1
Lift cable pairs|Pares de cables de elevacion|Pary linek podnoszacych
Lift or high access|Plataforma o acceso alto|Podnosnik lub praca na wysokosci
Lift or high-access fee|Cargo por plataforma o acceso alto|Oplata za podnosnik lub wysokosc
Lift or scaffold|Plataforma o andamio|Podnosnik lub rusztowanie
Lift or scaffold rental|Renta de plataforma o andamio|Wynajem podnosnika lub rusztowania
Light fixtures|Luminarias|Oprawy oswietleniowe
Lighting|Iluminacion|Oswietlenie
Lights & fans|Luces y ventiladores|Lampy i wentylatory
Line / end / corner posts|Postes de linea / extremo / esquina|Slupki posrednie / koncowe / narozne
Line set|Linea de refrigerante|Przewody chlodnicze
Line set, disconnect & condensate|Linea, desconectador y condensado|Przewody, rozlacznik i skropliny
Liner|Forro|Wklad kominowy
Load site|Sitio de carga|Miejsce zaladunku
Load site, dump site & tipping|Sitio de carga, descarga y vertedero|Zaladunek, zrzut i wysypisko
Load size|Tamano de carga|Wielkosc ladunku
Loaded mile|Milla cargada|Mila z ladunkiem
Loaded miles|Millas cargadas|Mile z ladunkiem
Loader|Cargador|Ladowarka
Loader / excavator load-out|Carga con cargador / excavadora|Zaladunek ladowarka / koparka
Loader load-out|Carga con cargador|Zaladunek ladowarka
Loader or skid steer|Cargador o minicargador|Ladowarka lub miniladowarka
Loads|Cargas|Ladunki
Lock changes|Cambio de cerraduras|Wymiana zamkow
Lock rates|Tarifas de cerraduras|Stawki zamkow
Lockout|Apertura por bloqueo|Otwarcie zatrzasnietych drzwi
Lockout service|Servicio de apertura|Usluga otwarcia drzwi
Locks changed|Cerraduras cambiadas|Wymienione zamki
Locks to rekey|Cerraduras a recodificar|Zamki do przekodowania
Locksmith|Cerrajero|Slusarz
Log haul-away|Retiro de troncos|Wywoz klod
Log haul-away loads|Cargas de troncos|Ladunki klod
Lot / drive|Lote / entrada|Plac / podjazd
Lot size|Tamano del lote|Wielkosc placu
Lumber|Madera|Drewno
Lumber / materials allowance|Partida para madera / materiales|Budzet na drewno / materialy
Lumber allowance|Partida para madera|Budzet na drewno
Machine|Maquina|Maszyna
Machine & material rates|Tarifas de maquina y material|Stawki maszyn i materialow
Machine hour|Hora de maquina|Godzina maszyny
Machine oil|Aceite de maquina|Olej maszynowy
Machine oil service|Servicio de aceite de maquina|Wymiana oleju maszynowego
Maintenance|Mantenimiento|Konserwacja
Maintenance supply kit|Kit de suministros de mantenimiento|Zestaw materialow konserwacyjnych
Maintenance tech|Tecnico de mantenimiento|Konserwator
Maintenance tune-ups|Ajustes de mantenimiento|Przeglady serwisowe
Maintenance visits|Visitas de mantenimiento|Wizyty konserwacyjne
Masking & prep kit|Kit de enmascarado y preparacion|Zestaw oslon i przygotowania
Masking & prep supplies|Suministros de enmascarado y preparacion|Materialy oslonowe i przygotowawcze
Material|Material|Material
Material rates|Tarifas de material|Stawki materialow
Material, truck & loads|Material, camion y cargas|Material, ciezarowka i ladunki
Materials allowance|Partida para materiales|Budzet na materialy
Mattress haul|Retiro de colchon|Wywoz materaca
Mattress haul-away|Retiro de colchones|Wywoz materacy
Mattresses|Colchones|Materace
Men|Hombres|Ludzie
Mesh roll|Rollo de malla|Rolka siatki
Mileage|Millaje|Mile dojazdu
Milling|Fresado|Frezowanie
Mini-split heads|Unidades mini split|Jednostki mini-split
Minimum load & mobilization|Carga minima y movilizacion|Minimalny ladunek i mobilizacja
Minimum loads|Cargas minimas|Minimalna liczba ladunkow
Minutes per walk|Minutos por paseo|Minuty na spacer
Mobilization|Movilizacion|Mobilizacja
Moisture barrier|Barrera de humedad|Bariera przeciwwilgociowa
Moisture map|Mapa de humedad|Mapa wilgotnosci
Moisture-resistant board|Tablaroca resistente a la humedad|Plyta wodoodporna
Moisture-resistant sheets|Hojas resistentes a la humedad|Plyty wodoodporne
Mold treatment|Tratamiento de moho|Usuwanie plesni
Monitor visit|Visita de seguimiento|Wizyta kontrolna
Monthly retainer|Cuota mensual|Abonament miesieczny
Mosquito yard treatment|Tratamiento de mosquitos en patio|Oprysk ogrodu na komary
Mosquito yard treatments|Tratamientos de mosquitos en patio|Opryski ogrodu na komary
Mounting & assembly|Montaje y armado|Montaz i skladanie
Move contents|Mover contenido|Przeniesienie rzeczy
Move-in / move-out|Mudanza de entrada / salida|Wprowadzka / wyprowadzka
Move-in / move-out clean|Limpieza por mudanza|Sprzatanie przy przeprowadzce
Mowing|Corte de cesped|Koszenie
Mowing visits|Visitas de corte|Wizyty koszenia
Mowing, trim, blow|Corte, orillado y soplado|Koszenie, podkaszanie, dmuchanie
MR sheet|Hoja resistente a la humedad|Plyta wodoodporna
Mud bucket 5gal|Cubeta de pasta 5 gal|Wiadro masy 5 gal
Mulch|Mulch|Kora
Mulch & beds|Mulch y jardineras|Kora i rabaty
Mulch installed|Mulch instalado|Rozlozona kora
Nail box|Caja de clavos|Pudelko gwozdzi
Nails / screws|Clavos / tornillos|Gwozdzie / wkrety
Nest removal|Retiro de nido|Usuniecie gniazda
Nests|Nidos|Gniazda
New appliance hookup|Conexion de electrodomestico nuevo|Podlaczenie nowego AGD
New appliances hooked up|Electrodomesticos nuevos conectados|Podlaczone nowe AGD
New circuits|Circuitos nuevos|Nowe obwody
New drywall|Tablaroca nueva|Nowe plyty g-k
New flooring|Piso nuevo|Nowa podloga
New garage door|Puerta de garaje nueva|Nowa brama garazowa
New garage doors|Puertas de garaje nuevas|Nowe bramy garazowe
New hardware & keys|Cerraduras nuevas y llaves|Nowe zamki i klucze
New lock|Cerradura nueva|Nowy zamek
New locks|Cerraduras nuevas|Nowe zamki
New sod|Pasto nuevo en rollo|Nowa darn
New trees|Arboles nuevos|Nowe drzewa
Night / weekend|Noche / fin de semana|Noc / weekend
Night / weekend haul|Acarreo de noche / fin de semana|Przewoz nocny / weekendowy
NM-B copper wire|Cable de cobre NM-B|Przewod miedziany NM-B
Odor or ozone treatment|Tratamiento de olor u ozono|Usuwanie zapachu lub ozonowanie
Oil service|Servicio de aceite|Wymiana oleju
Old asphalt removal & haul|Retiro y acarreo de asfalto viejo|Usuniecie i wywoz starego asfaltu
Old concrete removal & haul|Retiro y acarreo de concreto viejo|Usuniecie i wywoz starego betonu
Old drywall removal & haul|Retiro y acarreo de tablaroca vieja|Usuniecie i wywoz starych plyt g-k
Old fence removal & haul|Retiro y acarreo de cerca vieja|Usuniecie i wywoz starego ogrodzenia
Old flooring removal & haul|Retiro y acarreo de piso viejo|Usuniecie i wywoz starej podlogi
Old tile removal & haul|Retiro y acarreo de azulejo viejo|Usuniecie i wywoz starych plytek
Old unit removal|Retiro de equipo viejo|Demontaz starego urzadzenia
On-site fill|Relleno en sitio|Nasyp na miejscu
Opener|Abridor|Naped bramy
Opening & closing|Apertura y cierre|Otwarcie i zamkniecie
Operator + labor|Operador y mano de obra|Operator i robocizna
Outlets / switches|Contactos / apagadores|Gniazdka / wlaczniki
Outlets, switches & lights|Contactos, apagadores y luces|Gniazdka, wlaczniki i lampy
Oven clean|Limpieza de horno|Czyszczenie piekarnika
Oven interior|Interior de horno|Wnetrze piekarnika
Oven interior clean|Limpieza interior de horno|Czyszczenie wnetrza piekarnika
Overnight stays|Estancias nocturnas|Noclegi
Overseed|Resiembra|Dosiewka
Overweight|Sobrepeso|Nadwaga
Overweight permit / fee|Permiso / cargo por sobrepeso|Pozwolenie / oplata za nadwage
P-traps|Trampas P|Syfony
Pad & filters|Base y filtros|Podstawa i filtry
Paid travel time|Tiempo de viaje pagado|Platny czas dojazdu
Paint & construction debris|Pintura y residuos de obra|Farba i zabrudzenia budowlane
Paint rates|Tarifas de pintura|Stawki malowania
Painter caulk|Sellador para pintor|Akryl malarski
Painter caulk tubes|Tubos de sellador para pintor|Tuby akrylu malarskiego
Pane|Vidrio|Szyba
Pane clean|Limpieza de vidrio|Mycie szyby
Panel upgrade|Cambio de tablero|Wymiana tablicy
Panels / pickets|Paneles / tablas|Panele / sztachety
Panes / windows|Vidrios / ventanas|Szyby / okna
Panes scraped of paint or debris|Vidrios raspados de pintura o residuos|Szyby oczyszczone z farby lub zabrudzen
Panic bars & closers|Barras antipanico y cierrapuertas|Dzwignie antypaniczne i samozamykacze
Panic bars or door closers|Barras antipanico o cierrapuertas|Dzwignie antypaniczne lub samozamykacze
Paper tape rolls|Rollos de cinta de papel|Rolki tasmy papierowej
Parking stalls striped|Cajones de estacionamiento pintados|Wymalowane miejsca parkingowe
Part rates|Tarifas de piezas|Stawki czesci
Patch / filler kit|Kit de resane|Zestaw do latania
Patch repairs|Resanes|Latanie dziur
Pave area|Area a pavimentar|Powierzchnia do wybrukowania
Paver base gravel|Grava de base para adoquin|Zwir pod kostke
Paver material|Material de adoquin|Kostka brukowa
Paver patio or walk|Patio o camino de adoquin|Taras lub sciezka z kostki
Pavers|Adoquines|Kostka brukowa
Paving crew|Cuadrilla de pavimento|Ekipa brukarska
Permit|Permiso|Pozwolenie
Permit & inspection|Permiso e inspeccion|Pozwolenie i odbior
Permit & old unit removal|Permiso y retiro de equipo viejo|Pozwolenie i demontaz starego urzadzenia
Permit & traffic control|Permiso y control de trafico|Pozwolenie i kierowanie ruchem
Permit & utility disconnect|Permiso y desconexion de servicios|Pozwolenie i odlaczenie mediow
Permit & utility locate|Permiso y ubicacion de servicios|Pozwolenie i lokalizacja mediow
Permits|Permisos|Pozwolenia
Permits / fees|Permisos / cargos|Pozwolenia / oplaty
Permits & inspection fees|Permisos y cargos de inspeccion|Pozwolenia i oplaty za odbior
Pest treatment|Tratamiento de plagas|Zwalczanie szkodnikow
Pet & plant care|Cuidado de mascotas y plantas|Opieka nad zwierzetami i roslinami
Pet & plant care visits|Visitas de mascotas y plantas|Wizyty u zwierzat i roslin
Pet odor treatment|Tratamiento de olor de mascota|Usuwanie zapachu zwierzat
Pet taxi|Transporte de mascotas|Taksowka dla zwierzat
Pet taxi trips|Viajes de transporte de mascotas|Przejazdy ze zwierzeciem
Pet treatment|Tratamiento por mascotas|Zabieg po zwierzetach
PEX / copper pipe|Tuberia PEX / cobre|Rura PEX / miedziana
PEX/pipe|PEX/tuberia|PEX/rura
Photo eye pair|Par de fotoceldas|Para fotokomorek
Photo eyes|Fotoceldas|Fotokomorki
Pipe|Tuberia|Rura
Pipe & wire|Tuberia y cable|Rury i przewody
Pipe boots|Botas de tubo|Kolnierze rur
Pipe work|Tuberia|Instalacja rurowa
Pit / quarry|Banco / cantera|Zwirownia / kamieniolom
Pit cleaning|Limpieza de foso|Czyszczenie podszybia
Pit cleanings|Limpiezas de foso|Czyszczenia podszybia
Pitch waste factor|Factor de merma por pendiente|Wspolczynnik strat dla spadku
Pitless adapter|Adaptador sin fosa|Adapter studzienny
Pitless adapter & check valve|Adaptador sin fosa y valvula check|Adapter studzienny i zawor zwrotny
Pitless adapters|Adaptadores sin fosa|Adaptery studzienne
Plans & engineering|Planos e ingenieria|Projekty i inzynieria
Plant / yard|Planta / patio|Zaklad / plac
Plant protection|Proteccion de plantas|Ochrona roslin
Plants & shrubs|Plantas y arbustos|Rosliny i krzewy
Plants & trees|Plantas y arboles|Rosliny i drzewa
Plow / blow|Quitar nieve|Odsniezanie
Plow / blow lot & drive|Quitar nieve de lote y entrada|Odsniezanie placu i podjazdu
Plowing|Quitar nieve|Odsniezanie
Plumbing & electrical|Plomeria y electricidad|Hydraulika i elektryka
Plumbing fixtures|Muebles de bano y llaves|Armatura hydrauliczna
Plumbing permit|Permiso de plomeria|Pozwolenie hydrauliczne
Plumbing sub|Subcontratista de plomeria|Podwykonawca hydraulik
Pool / spa service visit|Visita de servicio de alberca / spa|Wizyta serwisowa basenu / spa
Pool chemicals|Quimicos de alberca|Chemia basenowa
Pool openings or closings|Aperturas o cierres de alberca|Otwarcia lub zamkniecia basenu
Pool service|Servicio de alberca|Serwis basenu
Pool tech|Tecnico de albercas|Technik basenowy
Post|Poste|Slupek
Post caps|Tapas de poste|Nasadki na slupki
Post concrete|Concreto para postes|Beton do slupkow
Post spacing|Separacion de postes|Rozstaw slupkow
Posts|Postes|Slupki
Posts dug in rock or concrete|Postes excavados en roca o concreto|Slupki w skale lub betonie
Pothole & patch repair|Reparacion de baches|Naprawa dziur i latanie
Potholes & patches|Baches y parches|Dziury i laty
PPE kit|Kit de proteccion personal|Zestaw ochrony osobistej
Prep, transitions & molding|Preparacion, transiciones y moldura|Przygotowanie, progi i listwy
Pressure switch|Interruptor de presion|Wylacznik cisnieniowy
Pressure switch & controls|Interruptor de presion y controles|Wylacznik cisnieniowy i sterowanie
Pressure tank|Tanque de presion|Zbiornik cisnieniowy
Preventive maintenance visit|Visita de mantenimiento preventivo|Wizyta konserwacji zapobiegawczej
Price by|Cobrar por|Cena za
Price per visit|Precio por visita|Cena za wizyte
Primer|Primer|Grunt
Professional cleaning supplies|Suministros profesionales de limpieza|Profesjonalne srodki czystosci
Programmable thermostat|Termostato programable|Termostat programowalny
Project area|Area del proyecto|Powierzchnia projektu
Project management|Administracion del proyecto|Zarzadzanie projektem
Project rates|Tarifas del proyecto|Stawki projektu
Project size|Tamano del proyecto|Wielkosc projektu
Protector|Protector|Impregnat
Prune|Poda|Przycinanie
Pump|Bomba|Pompa
Pump control boxes|Cajas de control de bomba|Skrzynki sterujace pompy
Pump fee|Cargo de bomba|Oplata za pompe
Pump or motor|Bomba o motor|Pompa lub silnik
Pumps or motors replaced|Bombas o motores reemplazados|Wymienione pompy lub silniki
PVC / poly pipe|Tuberia PVC / poli|Rura PVC / PE
Quarry / fill site|Cantera / sitio de relleno|Kamieniolom / miejsce nasypu
R-410A refrigerant|Refrigerante R-410A|Czynnik chlodniczy R-410A
Rail|Riel|Poprzeczka
Railing|Barandal|Balustrada
Rails|Rieles|Poprzeczki
Rails & gate hardware|Rieles y herrajes de puerta|Poprzeczki i okucia furtki
Rain sensor|Sensor de lluvia|Czujnik deszczu
Ready-mix concrete|Concreto premezclado|Beton towarowy
Rebar|Varilla|Zbrojenie
Rebar grid|Cuadricula de varilla|Siatka zbrojeniowa
Rebar spacing|Separacion de varilla|Rozstaw zbrojenia
Recessed lights|Luces empotradas|Oprawy wpuszczane
Recycle yard|Centro de reciclaje|Punkt recyklingu
Refrigerant|Refrigerante|Czynnik chlodniczy
Refrigerant line set|Linea de refrigerante|Przewody chlodnicze
Refrigerator interior|Interior de refrigerador|Wnetrze lodowki
Rekey|Recodificar|Przekodowanie
Rekey locks|Recodificar cerraduras|Przekodowanie zamkow
Remodel dumpster|Contenedor de remodelacion|Kontener na remont
Remodel permit|Permiso de remodelacion|Pozwolenie na remont
Remote|Control remoto|Pilot
Remotes|Controles remotos|Piloty
Remotes & keypad|Controles y teclado|Piloty i klawiatura
Remove old asphalt|Retirar asfalto viejo|Usuniecie starego asfaltu
Remove old concrete|Retirar concreto viejo|Usuniecie starego betonu
Remove old drywall|Retirar tablaroca vieja|Usuniecie starych plyt g-k
Remove old fence|Retirar cerca vieja|Usuniecie starego ogrodzenia
Remove old flooring|Retirar piso viejo|Usuniecie starej podlogi
Remove old tile|Retirar azulejo viejo|Usuniecie starych plytek
Replacement parts|Piezas de reemplazo|Czesci zamienne
Replacement system|Sistema de reemplazo|Wymiana systemu
Restoration crew|Cuadrilla de restauracion|Ekipa osuszajaca
Retaining wall & steps|Muro de contencion y escalones|Mur oporowy i schody
Retaining wall block|Bloque de muro de contencion|Bloczki muru oporowego
Return empty miles|Millas de regreso vacio|Mile pustego powrotu
Ridge cap|Cumbrera|Kalenica
Ridge cap shingles|Tejas de cumbrera|Gonty kalenicowe
Rock or concrete digging|Excavacion en roca o concreto|Kopanie w skale lub betonie
Rodent|Roedores|Gryzonie
Rodent service|Servicio de roedores|Zwalczanie gryzoni
Roller|Rodillo|Rolka
Roller / hinge kit|Kit de rodillos / bisagras|Zestaw rolek / zawiasow
Roller / hinge kits|Kits de rodillos / bisagras|Zestawy rolek / zawiasow
Rollers, cables & seal|Rodillos, cables y sello|Rolki, linki i uszczelka
Romex 12/2|Romex 12/2|Romex 12/2
Roof decking|Base de techo|Poszycie dachu
Roof decking sheets|Hojas de base de techo|Plyty poszycia dachu
Roof footprint|Huella del techo|Rzut dachu
Roof size|Tamano del techo|Wielkosc dachu
Roof snow & ice dam removal|Retiro de nieve y hielo del techo|Usuwanie sniegu i lodu z dachu
Roof snow & ice dams|Nieve y hielo en techo|Snieg i lod na dachu
Roof soft wash|Lavado suave de techo|Delikatne mycie dachu
Roof vents|Ventilas de techo|Wywietrzniki dachowe
Roofing dumpster|Contenedor de techos|Kontener dekarski
Roofing permit|Permiso de techo|Pozwolenie dekarskie
Room|Cuarto|Pokoj
Room area|Area del cuarto|Powierzchnia pokoju
Room size|Tamano del cuarto|Wielkosc pokoju
Rooms|Cuartos|Pokoje
Rooms cleaned out|Cuartos vaciados|Oproznione pomieszczenia
Rooms of contents moved|Cuartos con contenido movido|Pokoje z przeniesionymi rzeczami
Rooms of furniture moved|Cuartos con muebles movidos|Pokoje z przeniesionymi meblami
Rooms treated for bed bugs|Cuartos tratados contra chinches|Pokoje odpluskwione
Rot repair|Reparacion de madera podrida|Naprawa zgnilizny
Rot repairs|Reparaciones de madera podrida|Naprawy zgnilizny
Rust & oil stains|Manchas de oxido y aceite|Plamy rdzy i oleju
Rust or oil stains treated|Manchas de oxido o aceite tratadas|Usuniete plamy rdzy lub oleju
Safe opening|Apertura de caja fuerte|Otwarcie sejfu
Salt bag|Bolsa de sal|Worek soli
Salt cell|Celda de sal|Cela solna
Salt chlorine cell|Celda de cloro salino|Cela chloratora solnego
Same-day or after hours|Mismo dia o fuera de horario|Tego samego dnia lub po godzinach
Same-day or after-hours fee|Cargo por mismo dia o fuera de horario|Oplata za ten sam dzien lub po godzinach
Sand|Arena|Piasek
Sand / grit|Arena / grava fina|Piasek / grys
Sand & refinish hardwood|Lijar y renovar duela|Cyklinowanie podlogi
Sand bag|Bolsa de arena|Worek piasku
Sand bags|Bolsas de arena|Worki piasku
Saw-cut control joints|Juntas de control cortadas|Nacinane dylatacje
Saw-cut joints|Juntas cortadas|Nacinane dylatacje
Scaffold|Andamio|Rusztowanie
Scaffold rental|Renta de andamio|Wynajem rusztowania
Scheduled dog walks|Paseos programados|Umowione spacery z psem
Screen clean|Limpieza de mosquitero|Mycie moskitiery
Screen wash|Lavado de mosquiteros|Mycie moskitier
Screened topsoil|Tierra vegetal cernida|Przesiana ziemia urodzajna
Screens|Mosquiteros|Moskitiery
Screens to clean|Mosquiteros a limpiar|Moskitiery do mycia
Screw box|Caja de tornillos|Pudelko wkretow
Seal|Sello|Uszczelka
Seal / gasket|Sello / empaque|Uszczelka
Seal entry points|Sellar puntos de entrada|Uszczelnienie otworow
Sealant tube|Tubo de sellador|Tuba uszczelniacza
Sealant tubes|Tubos de sellador|Tuby uszczelniacza
Sealcoat|Sellador de asfalto|Powloka uszczelniajaca
Seasonal contract|Contrato de temporada|Umowa sezonowa
Seed|Semilla|Nasiona
Semi end dump|Semi de volteo trasero|Naczepa wywrotka tylna
Semi end dump haul|Acarreo con semi de volteo trasero|Przewoz naczepa wywrotka
Service call|Visita de servicio|Wizyta serwisowa
Service call / troubleshooting|Visita de servicio / diagnostico|Wizyta serwisowa / diagnostyka
Service call & permit|Visita de servicio y permiso|Wizyta serwisowa i pozwolenie
Service call & tune-up|Visita de servicio y ajuste|Wizyta serwisowa i regulacja
Service rates|Tarifas de servicio|Stawki uslug
Service visits|Visitas de servicio|Wizyty serwisowe
Sheathing|Forro estructural|Poszycie
Sheathing sheet|Hoja de forro|Plyta poszycia
Sheathing sheets|Hojas de forro|Plyty poszycia
Sheathing, crown & blocking|Forro, moldura de corona y refuerzos|Poszycie, listwa sufitowa i klocki
Shed or hot tub tear-down|Desmonte de cobertizo o jacuzzi|Rozbiorka szopy lub jacuzzi
Shed, deck or garage|Cobertizo, deck o garaje|Szopa, taras lub garaz
Sheds or hot tubs torn down|Cobertizos o jacuzzis desmontados|Rozebrane szopy lub jacuzzi
Sheds, decks or garages removed|Cobertizos, decks o garajes retirados|Usuniete szopy, tarasy lub garaze
Sheet|Hoja|Plyta
Shingles|Tejas|Gonty
Shock bag|Bolsa de cloro shock|Worek chloru szokowego
Shock bags|Bolsas de cloro shock|Worki chloru szokowego
Shock treatment|Tratamiento de shock|Chlorowanie szokowe
Shoe / quarter round|Moldura de cuarto redondo|Cwiercwalek
Shoe molding|Moldura de zoclo|Listwa przypodlogowa
Shower niches|Nichos de regadera|Wneki prysznicowe
Shower pan & niche|Base y nicho de regadera|Brodzik i wneka
Shower pans|Bases de regadera|Brodziki
Shrubs & hedges|Arbustos y setos|Krzewy i zywoploty
Shrubs trimmed|Arbustos podados|Przyciete krzewy
Shutoff|Llave de paso|Zawor odcinajacy
Shutoff valves|Llaves de paso|Zawory odcinajace
Sidewalk|Banqueta|Chodnik
Sidewalk clear|Despeje de banqueta|Odsniezenie chodnika
Sidewalk clearing|Despeje de banqueta|Odsniezanie chodnika
Site clearing|Despeje del terreno|Oczyszczenie terenu
Skid steer or excavator|Minicargador o excavadora|Miniladowarka lub koparka
Skylight|Tragaluz|Swietlik
Skylight clean|Limpieza de tragaluz|Mycie swietlika
Skylights|Tragaluces|Swietliki
Skylights & chimney|Tragaluces y chimenea|Swietliki i komin
Slab depth|Espesor de losa|Grubosc plyty
Slab size|Tamano de losa|Wymiary plyty
Smart locks|Cerraduras inteligentes|Inteligentne zamki
Smart locks or keypads|Cerraduras inteligentes o teclados|Inteligentne zamki lub klawiatury
Smoke / CO detectors|Detectores de humo / CO|Czujniki dymu / CO
Snow haul loads|Cargas de nieve|Ladunki sniegu
Sod|Pasto en rollo|Darn
Sod pallets / rolls|Tarimas / rollos de pasto|Palety / rolki darni
Soft-wash house / siding|Lavado suave de casa / revestimiento|Delikatne mycie domu / elewacji
Soil, edging & drain|Tierra, borde y drenaje|Ziemia, obrzeza i drenaz
Spa visit|Visita de spa|Wizyta przy spa
Spacers|Separadores|Krzyzyki
Split system equipment|Equipo de sistema split|Urzadzenia systemu split
Spoil haul-off|Retiro de tierra|Wywoz urobku
Spray / rotor heads|Aspersores / rotores|Zraszacze statyczne / obrotowe
Spring pair|Par de resortes|Para sprezyn
Spring start-ups|Arranques de primavera|Uruchomienia wiosenne
Square feet|Pies cuadrados|Stopy kwadratowe
Stain or sealer|Tinte o sellador|Bejca lub impregnat
Stain spots|Manchas|Plamy
Stain spots treated|Manchas tratadas|Usuniete plamy
Stainless chimney cap|Tapa de chimenea inoxidable|Nierdzewna czapa kominowa
Stainless flue liner|Forro de tiro inoxidable|Nierdzewny wklad kominowy
Stair carries|Tramos de escalera cargando|Wnoszenie po schodach
Stair carry surcharge|Recargo por escaleras|Doplata za schody
Stair cleaning|Limpieza de escaleras|Czyszczenie schodow
Stair fee|Cargo por escalera|Oplata za schody
Stair flights|Tramos de escalera|Biegi schodow
Stair steps covered|Escalones cubiertos|Obudowane stopnie
Stair treads|Huellas de escalera|Stopnie schodow
Stairs|Escaleras|Schody
Stairs & railing|Escaleras y barandal|Schody i balustrada
Stamped or exposed finish|Acabado estampado o expuesto|Wykonczenie stemplowane lub plukane
Start-up & winterizing|Arranque y preparacion de invierno|Uruchomienie i zimowanie
Step / wall flashing|Tapajuntas de escalon / muro|Obrobka schodkowa / scienna
Steps & entries|Escalones y entradas|Schody i wejscia
Steps & entries shoveled|Escalones y entradas paleados|Odsniezone schody i wejscia
Stone|Piedra|Kamien
Stone steps|Escalones de piedra|Kamienne schody
Stop fee|Cargo por parada|Oplata za postoj
Stories|Pisos|Pietra
Storm events|Tormentas|Burze
Storm or emergency call|Llamada por tormenta o emergencia|Wezwanie po burzy lub awaryjne
Storm service|Servicio por tormenta|Obsluga burzy
Storm windows|Contraventanas|Okna zewnetrzne
Striping & wheel stops|Lineas y topes|Linie i ograniczniki
Structural fill|Relleno estructural|Nasyp konstrukcyjny
Stump grind|Triturado de tocon|Frezowanie pnia
Stump grinding|Triturado de tocones|Frezowanie pni
Stumps to grind|Tocones a triturar|Pnie do frezowania
Subfloor repair|Reparacion de subpiso|Naprawa podloza
Subfloor sheets replaced|Hojas de subpiso reemplazadas|Wymienione plyty podloza
Submersible well pump|Bomba sumergible de pozo|Glebinowa pompa studzienna
Sump pump & disposal|Bomba de sumidero y triturador|Pompa sciekowa i mlynek
Sump pumps|Bombas de sumidero|Pompy sciekowe
Super dump|Volteo super dump|Wywrotka super dump
Super dump haul|Acarreo con super dump|Przewoz wywrotka super dump
Supplies kit|Kit de suministros|Zestaw materialow
Supply pipe|Tuberia de suministro|Rura zasilajaca
Supply rates|Tarifas de suministros|Stawki materialow
Sweep|Limpieza|Czyszczenie
Sweep tech|Tecnico de chimeneas|Kominiarz
Synthetic underlayment|Membrana sintetica|Membrana syntetyczna
System size|Tamano del sistema|Wielkosc systemu
Tack|Liga asfaltica|Skropienie
Tack coat|Riego de liga|Skropienie asfaltowe
Tandem dump|Volteo tandem|Wywrotka tandem
Tandem dump haul|Acarreo con volteo tandem|Przewoz wywrotka tandem
Tank water heater|Calentador de agua con tanque|Podgrzewacz wody ze zbiornikiem
Tape roll|Rollo de cinta|Rolka tasmy
Tarped loads|Cargas con lona|Ladunki pod plandeka
Tarping|Lona|Plandeka
Tear-off & dumpster|Desmonte y contenedor|Zrywanie i kontener
Tear-out|Desmonte|Demontaz
Tear-out & containment|Desmonte y contencion|Demontaz i izolacja
Technician|Tecnico|Technik
Temp fence|Cerca temporal|Ogrodzenie tymczasowe
Temp power allowance|Partida para energia temporal|Budzet na prad tymczasowy
Temp toilet|Bano portatil|Toaleta przenosna
Temporary demo fence|Cerca temporal de demolicion|Tymczasowe ogrodzenie rozbiorki
Temporary facilities|Instalaciones temporales|Zaplecze tymczasowe
Temporary fence|Cerca temporal|Ogrodzenie tymczasowe
Temporary power allowance|Partida para energia temporal|Budzet na prad tymczasowy
Temporary toilet|Bano portatil|Toaleta przenosna
Termite treatment|Tratamiento de termitas|Zwalczanie termitow
Texture|Textura|Tekstura
Texture coat|Capa de textura|Warstwa tekstury
Thermostat|Termostato|Termostat
Thinset bag|Bolsa de thinset|Worek kleju do plytek
Thinset bags|Bolsas de thinset|Worki kleju do plytek
Thinset mortar|Mortero thinset|Zaprawa klejowa
Tile|Azulejo|Plytki
Tile & grout cleaning|Limpieza de azulejo y lechada|Czyszczenie plytek i fug
Tile area|Area de azulejo|Powierzchnia plytek
Tile setter|Azulejero|Glazurnik
Tile spacers|Separadores de azulejo|Krzyzyki do plytek
Tile trim / bullnose|Remate de azulejo|Listwa / zakonczenie plytek
Tires|Llantas|Opony
Tires, TVs & electronics|Llantas, televisores y electronicos|Opony, telewizory i elektronika
Tons|Toneladas|Tony
Topsoil|Tierra vegetal|Ziemia urodzajna
Torsion spring pair|Par de resortes de torsion|Para sprezyn skretnych
Torsion springs|Resortes de torsion|Sprezyny skretne
Track / sill detail|Detalle de riel / repisa|Czyszczenie prowadnic / parapetow
Track clean|Limpieza de riel|Czyszczenie prowadnicy
Tracks / sills|Rieles / repisas|Prowadnice / parapety
Tracks & skylights|Rieles y tragaluces|Prowadnice i swietliki
Transition|Transicion|Prog
Transitions / reducers|Transiciones / reductores|Progi / redukcje
Trap|Trampa|Syfon
Traps|Trampas|Syfony
Trash-out|Vaciado de basura|Wywoz smieci
Trash-out loads|Cargas de basura|Ladunki smieci
Trash, restrooms & restocking|Basura, banos y reabastecimiento|Smieci, toalety i uzupelnianie
Travel time: yard or shop to first load, and last unload back to the yard|Tiempo de viaje: del patio o taller a la primera carga, y de la ultima descarga de vuelta al patio|Czas dojazdu: z bazy do pierwszego zaladunku i z ostatniego rozladunku do bazy
Treatment|Tratamiento|Zabieg
Tree permit & traffic control|Permiso de arboles y control de trafico|Pozwolenie na wycinke i kierowanie ruchem
Tree removal|Retiro de arboles|Wycinka drzew
Tree work|Trabajo de arboles|Prace przy drzewach
Trees to prune|Arboles a podar|Drzewa do przyciecia
Trees to remove|Arboles a retirar|Drzewa do wycinki
Trench & water line|Zanja y linea de agua|Wykop i rura wodna
Trenching|Zanjas|Wykopy liniowe
Tri-axle dump|Volteo de tres ejes|Wywrotka trzyosiowa
Tri-axle dump haul|Acarreo con volteo de tres ejes|Przewoz wywrotka trzyosiowa
Trim|Moldura|Listwy
Trim / casing|Moldura / marcos|Listwy / opaski
Trim / casing paint|Pintura de moldura / marcos|Malowanie listew / opasek
Trim & doors|Moldura y puertas|Listwy i drzwi
Trim & sealant|Remate y sellador|Listwy i uszczelniacz
Trim paint|Pintura de moldura|Malowanie listew
Trim piece|Pieza de remate|Listwa
Trip / minimum|Viaje / minimo|Dojazd / minimum
Trip / service call|Viaje / visita de servicio|Dojazd / wizyta serwisowa
Trip charge|Cargo por viaje|Oplata za dojazd
Truck + driver|Camion y chofer|Ciezarowka z kierowca
Truck hauling|Acarreo en camion|Przewoz ciezarowka
Truck load|Carga de camion|Ladunek ciezarowki
Truck loads|Cargas de camion|Ladunki ciezarowki
Truck type / capacity|Tipo / capacidad de camion|Typ / pojemnosc ciezarowki
Tub or shower units|Tinas o regaderas|Wanny lub prysznice
Tub, shower & wall tile|Tina, regadera y azulejo de pared|Wanna, prysznic i plytki scienne
Tune-up & duct cleaning|Ajuste y limpieza de ductos|Przeglad i czyszczenie kanalow
Turf seed|Semilla de cesped|Nasiona trawy
TVs & monitors|Televisores y monitores|Telewizory i monitory
TVs & shelves mounted|Televisores y repisas montados|Zamontowane telewizory i polki
Underlayment|Bajo piso|Podklad
Underlayment roll|Rollo de membrana|Rolka podkladu
Unit turns|Cambios de inquilino|Przygotowanie lokali
Units turned & cleaned|Unidades preparadas y limpias|Przygotowane i posprzatane lokale
Upholstered pieces|Muebles tapizados|Meble tapicerowane
Upholstery & rugs|Tapiceria y tapetes|Tapicerka i dywaniki
Utility disconnect|Desconexion de servicios|Odlaczenie mediow
Valve|Valvula|Zawor
Valves & fittings kit|Kit de valvulas y conexiones|Zestaw zaworow i zlaczek
Vapor barrier|Barrera de vapor|Paroizolacja
Vendor wait|Espera de proveedor|Oczekiwanie na dostawce
Vendor wait & after hours|Espera de proveedor y fuera de horario|Oczekiwanie na dostawce i po godzinach
Vendor wait hours|Horas de espera de proveedor|Godziny oczekiwania na dostawce
Vendor wait time|Tiempo de espera de proveedor|Czas oczekiwania na dostawce
Vents & pipe boots|Ventilas y botas de tubo|Wywietrzniki i kolnierze
Visit|Visita|Wizyta
Visit charge|Cargo por visita|Oplata za wizyte
Visits|Visitas|Wizyty
Wait time|Tiempo de espera|Czas postoju
Walk|Paseo|Spacer
Walk / drive gates|Puertas peatonales / de entrada|Furtki / bramy
Walk schedule|Horario de paseos|Plan spacerow
Walk visits|Paseos|Spacery
Walker|Paseador|Opiekun psow
Wall & ceiling paint|Pintura de paredes y techos|Malowanie scian i sufitow
Wall area|Area de pared|Powierzchnia scian
Wall insulation|Aislamiento de pared|Izolacja scian
Wall patches|Resanes de pared|Latanie scian
Wall removal|Retiro de muro|Wyburzenie sciany
Wall tile|Azulejo de pared|Plytki scienne
Wallpaper removal|Retiro de papel tapiz|Usuwanie tapety
Walls & ceilings|Paredes y techos|Sciany i sufity
Wash crew|Cuadrilla de lavado|Ekipa myjaca
Wash rates|Tarifas de lavado|Stawki mycia
Wasp nest removal|Retiro de nido de avispas|Usuniecie gniazda os
Wasp nests|Nidos de avispas|Gniazda os
Waste|Merma|Odpad
Waste bag packs|Paquetes de bolsas|Paczki workow
Water extraction|Extraccion de agua|Odessanie wody
Water filter or softener|Filtro o suavizador de agua|Filtr lub zmiekczacz wody
Water filters or softeners|Filtros o suavizadores de agua|Filtry lub zmiekczacze wody
Water heater|Calentador de agua|Podgrzewacz wody
Water test|Prueba de agua|Badanie wody
Waterproofing|Impermeabilizacion|Hydroizolacja
Waterproofing membrane|Membrana impermeable|Membrana hydroizolacyjna
Wear-parts kit|Kit de piezas de desgaste|Zestaw czesci zuzywalnych
Weatherstrip|Burlete|Uszczelka
Weed control|Control de maleza|Zwalczanie chwastow
Weed fabric|Tela contra maleza|Wloknina przeciw chwastom
Weekend & holiday walks|Paseos de fin de semana y festivos|Spacery w weekendy i swieta
Weekend or holiday walk surcharge|Recargo por paseo en fin de semana o festivo|Doplata za spacer w weekend lub swieto
Well & flow inspection|Inspeccion de pozo y flujo|Inspekcja studni i przeplywu
Well tech|Tecnico de pozos|Technik studni
Well visit|Visita al pozo|Wizyta przy studni
Wet material tear-out|Desmonte de material mojado|Usuniecie mokrych materialow
Wheel stops & signs|Topes y senales|Ograniczniki i znaki
Whole-home deep clean|Limpieza profunda de toda la casa|Gruntowne sprzatanie calego domu
Width|Ancho|Szerokosc
Window tech|Tecnico de ventanas|Pracownik mycia okien
Windows|Ventanas|Okna
Winterizing blowouts|Purgas de invierno|Przedmuchy na zime
Wire|Cable|Przewod
Wire mesh|Malla de alambre|Siatka zbrojeniowa
Wire run|Tramo de cable|Dlugosc przewodu
Wire splice kit|Kit de empalme|Zestaw do laczenia przewodow
Wireless keypads|Teclados inalambricos|Klawiatury bezprzewodowe
Yard cleanup visits|Visitas de limpieza de patio|Wizyty sprzatania ogrodu
Zone install|Instalacion de zona|Montaz strefy
Zone valves|Valvulas de zona|Zawory strefowe
Zones|Zonas|Strefy
Zones & heads|Zonas y aspersores|Strefy i zraszacze
`;

function parse(table) {
  return Object.fromEntries(
    table
      .trim()
      .split("\n")
      .map((row) => {
        const [en, es, pl] = row.trim().split("|");
        return [en, [es, pl]];
      }),
  );
}

export const TRADE_UI_UNITS = parse(UNITS);
export const TRADE_UI_PHRASES = parse(PHRASES);
