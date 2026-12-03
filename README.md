# FamilyHub V1 – prototyp

## Testa lokalt
Kör `python -m http.server 8000` i mappen och öppna http://localhost:8000. Demoläget sparar uppgifter lokalt. Använd endast testdata. 

## GitHub Pages
Skapa ett repository, ladda upp filerna i denna mapp (inte zip-filen). Settings > Pages > Deploy from a branch > main / root. Öppna publicerad adress. 

## Gemensam databas
Skapa ett nytt Supabase-projekt tillsammans med ansvarig vuxen. Kör schema.sql en gång i SQL Editor. Kopiera Project URL och publishable key (eller anon key) till config.js. Använd aldrig service_role eller secret key i klienten. Konfigurera Authentication > URL Configuration med GitHub Pages-adressen som Site URL och tillåten redirect. Behåll e-postbekräftelse aktiverad. Publicera ändringen. Skapa konto, bekräfta e-post, logga in och skapa familj. Under Mer skapas en engångskod giltig 24 timmar. Dela den privat med en familjemedlem som har eget konto. Alla medlemmar kan skapa inbjudningar i denna prototyp.

## Kontroll före verklig användning
Testa med två konton i samma familj och ett tredje i en annan familj. Kontrollera att listor synkas, att privata meddelanden endast visas för avsändare/mottagare och att tredje kontot inte kan läsa eller ändra data. Testa även via API, inte bara gränssnittet. RLS är avsett att skydda data men har inte verifierats mot en live-databas. Meddelanden är inte end-to-end-krypterade. Använd inte känsliga uppgifter innan säkerheten verifierats. Inga privata data i GitHub. 

## Begränsningar
Kalender är en datumordnad lista, inte månadsvy. Ingen individuell kalenderfärg, pushnotis, läskvitto, uppgiftstilldelning, profilredigering eller separat administratörsroll ännu. Chattens räknare visar antal synliga meddelanden, inte olästa. Realtid kräver internet och konfigurerad Supabase. Offline stöder appskalet och lokal demo, inte synkning av riktiga data. Installationsstöd varierar mellan webbläsare; välj Lägg till på hemskärmen där tillgängligt. Testa med exempeldata först. 
