this plan encompasses the ability to paste in a tracklist and have it parse into
an array of the tracklist object.

COCANHA / TARTA RELENA / LOS SARA FONTÁN - El trap de la pesseta JOHN ZIEMAN
-Idnwannalookat ETER GORDON + DAVID CUNNINGHAM - Austria SABATURIN - Razheta
YASHLIK Nahshamda - Sen Π. ΔΙΟΝΎΣΙΟΣ ΤΑΜΠΆΚΗΣ - Techno SIMO CELL + ABDULLAH
MINIAWY ft LORD SPIKEHEART - I See the Stadium STATIC EFFECT - Untitled XEXA -
Kizomba 003 ZOMES - Syster BASILE - Il tubo dell’anno ISHAAQ AARKISTRA - Ojämna
Lag PRINCE ỌMỌ LAWAL-OSULA & HIS ẸBỌNỌTỌ MUSIC ORGANISATION OF NIGERIA - Imara
Imaduoyi SCHALK ROCK - Drum tritt ne’ in Arsch PTA’S - Tiger QUARTETTO CETRA-
Crapa Pelada JOE HARVEY-WHYTE + GEIR SUNDSTØL - Rørvikelva

tracklists will come in a different formats. there will be different formats.
for example, this one is a format of

{SONG_NAME} - {ARTIST NAME}

we will have regex parsers stored like this:

type TracklistParser = { title: string; expression: RegexString; }

these will stay in a new database table (open to feedback here):

tracklist_parsers with 3 columns title | expression | created_at

there will be an endpoint for getting all the parsers. we will surface this on
the front end so the user can choose.

ok, maybe no databse for now. just a todo for later on to add one if we need
that.

for now, there will be a new route for getting the parsers, in that route we
will define the regex parsers and send it back to the client.

where should parsing happen? im partial to it happening on the front end. we
send them the rule set, they parse it

okay... maybe no backend route. this could all live on the frontend probably.

within the add tracklist modal, we'll define the parsers. then we'll use that to
generate the tracklist fields.
