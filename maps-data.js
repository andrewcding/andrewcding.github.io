// Every map on the site, newest first. Adding a map = adding one entry here.
//   group:    'interactive' or 'print' (drives the filter on the maps page)
//   thumb:    960x600 image in thumbs/, or null to show the placeholder tile
//   lead:     optional squarer image for the big first card on the home page
//   focus:    optional CSS object-position, for when the card crops the image
//   mark:     optional small logo shown after the title
//   newTab:   open in a new tab (full-screen apps and outside links)
//   pdf:      the link is a PDF (shown next to the year)
//   (a ?v=2 or similar after a file name only forces browsers to drop their saved copy; bump it when a file is replaced)
//   featured: 1, 2, 3 = position on the home page
const MAPS = [
    {
        title: 'MATSim Model Visualization',
        year: 2026, kind: 'web map', group: 'interactive',
        href: 'eth-webmap/', newTab: true, featured: 1,
        // alternate close-up of road volumes: matsim-webmap-roads.jpg and matsim-webmap-roads-lead.jpg
        thumb: 'thumbs/matsim-webmap.jpg?v=4',
        lead: 'thumbs/matsim-webmap-lead.jpg?v=4',
        blurb: 'Public demo of a transport-simulation validation platform I started at ETH Zürich, running a Canton of Zürich scenario in the browser.',
    },
    {
        title: 'MATSim Model Dashboard',
        year: 2026, kind: 'dashboard', group: 'interactive',
        href: 'eth-dashboard/', newTab: true,
        thumb: 'thumbs/matsim-dashboard.jpg?v=2',
        blurb: 'Companion dashboard for the same simulation: mode share and trip distance charts by municipality.',
    },
    {
        title: 'Hiking Map',
        year: 2026, kind: 'web map', group: 'interactive',
        href: 'hiking.html',
        thumb: 'thumbs/hiking-map.jpg',
        blurb: 'Every hike I have recorded, each with its route and elevation profile.',
    },
    {
        title: 'Flight Isochrones',
        year: 2025, kind: 'web map', group: 'interactive',
        href: 'flightisochrones/', newTab: true, featured: 2,
        thumb: 'thumbs/flight-isochrones.jpg?v=2',
        blurb: 'Direct flights from major airport hubs, and how far you can get from each in a given amount of time.',
    },
    {
        title: 'Myanmar Civil War - Remote Sensing Analysis',
        year: 2024, kind: 'poster', group: 'print',
        href: 'pdfs/GEOG471_FinalPoster.pdf', newTab: true, pdf: true,
        thumb: 'thumbs/myanmar.jpg',
        blurb: 'Land cover and nighttime light change during the Myanmar Civil War, compared from satellite imagery.',
    },
    {
        title: 'ESRI ECCE App Challenge - Metro Booming',
        year: 2024, kind: 'web app', group: 'interactive',
        href: 'https://metrobooming.vercel.app/', newTab: true, external: true,
        thumb: 'thumbs/metro-booming.jpg?v=8',
        blurb: 'Vancouver\'s housing shortage in 3D, and how re-zoning single-family lots could change it. 1st runner-up.',
    },
    {
        title: 'Langley Skytrain Extension',
        year: 2024, kind: 'web map', group: 'interactive',
        href: 'langleytransit.html', newTab: true,
        thumb: 'thumbs/langley.jpg',
        blurb: 'Transit reach from Langley City Centre Station, before and after the SkyTrain extension.',
    },
    {
        title: 'BA Group - Demographics Module',
        year: 2023, kind: 'web map', group: 'interactive',
        href: 'BAdemographics.html', newTab: true,
        thumb: 'thumbs/ba-demographics.jpg',
        blurb: 'Population counts within a travel reach, a buffer or a hand-drawn polygon.',
    },
    {
        title: 'BA Group - Durham Regional Development Module',
        year: 2023, kind: 'web map', group: 'interactive',
        href: 'BAdurham.html', newTab: true,
        thumb: 'thumbs/ba-durham.jpg',
        blurb: 'Development areas, roads and transit in Durham Region as layers you can switch on and off.',
    },
    {
        title: 'Travel Map',
        year: 2023, kind: 'web map', group: 'interactive',
        href: 'travel.html',
        thumb: 'thumbs/travel-map.jpg?v=3',
        blurb: 'A globe of the countries and places I have visited.',
    },
    {
        title: 'Region of Waterloo - Water Services Operations Map',
        year: 2021, kind: 'print map', group: 'print',
        href: 'pdfs/OperationsMap.pdf', newTab: true, pdf: true,
        thumb: 'thumbs/operations-map.jpg',
        blurb: 'Tri-City operations map made for Region of Waterloo Water Services.',
    },
    {
        title: 'Bathymetric Map of the Great Lakes',
        year: 2020, kind: 'print map', group: 'print',
        href: 'greatlakesmap.html', featured: 3,
        thumb: 'thumbs/great-lakes.jpg?v=3',
        blurb: 'The Great Lakes in Lambert Conformal Conic, with bathymetry from NOAA.',
    },
    // Left out for now: on 2026-12-12 the city's page loaded but showed "Item does not exist or is
    // inaccessible" in place of the map. Put it back if the app comes back online.
    // {
    //     title: 'City of Peterborough - Interactive Walking Tour Web App',
    //     year: 2020, kind: 'web app', group: 'interactive',
    //     href: 'https://webmap.peterborough.ca/heritagewalkingtour/', newTab: true, external: true,
    //     thumb: null,
    //     blurb: 'Heritage walking tour built with ArcGIS Web AppBuilder and ArcGIS Online.',
    // },
    {
        title: 'City of Peterborough - Heritage Styled Basemap',
        year: 2020, kind: 'print map', group: 'print',
        href: 'PeterboroughBasemap.html',
        thumb: 'thumbs/peterborough-basemap.jpg',
        blurb: 'A basemap of Peterborough drawn in the style of a heritage map.',
    },
    {
        title: '2019 International Geography Olympiad - Poster Competition Submission',
        mark: 'imgs/igeo-logo.png',
        year: 2019, kind: 'poster', group: 'print',
        href: 'pdfs/iGeo2019Poster_Canada.pdf', newTab: true, pdf: true,
        thumb: 'thumbs/igeo-poster.jpg',
        blurb: 'Gold-medal poster on the Greater Toronto Area and Canada\'s place in the smart city movement.',
    },
    {
        title: 'Tableau Student Viz Contest - An Analysis of Global Flight Routes',
        year: 2019, kind: 'dashboard', group: 'interactive',
        href: 'https://public.tableau.com/app/profile/andrew.ding/viz/AnAnalysisofGlobalFlightRoutes/Dashboard1', newTab: true, external: true,
        thumb: 'thumbs/tableau-flight-routes.jpg',
        blurb: 'Interactive infographic of trends in international aviation routes.',
    },
];
