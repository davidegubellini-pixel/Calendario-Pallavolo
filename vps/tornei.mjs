// Tornei di cui mostrare i turni non ancora decisi, letti dalla loro pagina web.
// team = una parte del nome della squadra in Bordocampo; pageTeam = come è scritta nella pagina; gyms = indirizzi per la mappa.
// Le partite vere, con i nomi scritti dal sito, arrivano invece da Bordocampo. Finito il torneo la voce si può togliere.
export const TORNEI = [{
  team: "Torneo Torri", name: "Volley Christmas Cup", pageTeam: "PALLAVOLO OZZANO",
  url: "https://www.unionesportivatorri.com/torneo_natale/risultati14.php",
  gyms: { // da campi.php del torneo
    "PALALTAIR": "Via Giambattista Piazzetta 18, Vicenza",
    "PAL. S.M. TIEPOLO": "Via Palemone 14, Vicenza",
    "PAL. S.E. GHIROTTI": "Via Lago d'Iseo, Vicenza",
    "PALASPORT CREAZZO": "Via Alessandro Manzoni 2B, Creazzo VI",
    "PALAZZETTO DI CAMISANO": "Via Stadio 13, Camisano Vicentino VI",
    "PALASPORT CAMISANO": "Via Stadio 13, Camisano Vicentino VI",
    "PAL. COM. CAMISANO": "Via Europa 45, Camisano Vicentino VI",
    "PAL. COM. POIANELLA": "Via XXV Aprile 22, Poianella VI",
    "PAL. S.M. MAROLA": "Via degli Ippocastani, Marola, Torri di Quartesolo VI",
    "PALAZZETTO DI VICENZA": "Via Goldoni, Vicenza",
  },
}];
