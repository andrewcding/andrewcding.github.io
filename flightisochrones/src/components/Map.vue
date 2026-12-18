<template>
    <div>
        <div ref="mapContainer" class="map-container">
        </div>
        
        <!-- Airport legend -->
        <!-- (On a phone a legend is folded away until its title is tapped: see toggleLegend) -->
        <div id="airport-legend" class="map-legend" :class="{ folded: !legendOpen }" v-if="showAirportLegend">
            <h3 class="legend-title" @click="toggleLegend">Legend <span class="legend-fold">{{ legendOpen ? '▾' : '▸' }}</span></h3>
            <div class="legend-body" v-show="legendOpen">
            <hr style="margin-top: 0px; margin-bottom: 10px;">
            <div class="legend-item">
                <div class="legend-symbol" style="width: 14px; height: 14px;">
                    <span class="legend-icon" style="font-size: 9px">✈︎</span>
                </div>
                <span class="legend-label-airport">100 direct flights</span>
            </div>
            <div class="legend-item">
                <div class="legend-symbol" style="width: 18px; height: 18px;">
                    <span class="legend-icon" style="font-size: 11.5px">✈︎</span>
                </div>
                <span class="legend-label-airport">150 direct flights</span>
            </div>
            <div class="legend-item">
                <div class="legend-symbol" style="width: 22px; height: 22px;">
                    <span class="legend-icon" style="font-size: 14px">✈︎</span>
                </div>
                <span class="legend-label-airport">200 direct flights</span>
            </div>
            </div>
        </div>
        
        <!-- Legend for the direction comparison, the route symbology and the wind -->
        <div id="route-legend" class="map-legend" :class="{ folded: !legendOpen }" v-if="compareDirections || showRouteLegend || showWind">
            <h3 class="legend-title" @click="toggleLegend">Legend <span class="legend-fold">{{ legendOpen ? '▾' : '▸' }}</span></h3>
            <div class="legend-body" v-show="legendOpen">
            <hr style="margin-top: 0px; margin-bottom: 10px;">

            <!-- Outbound / Inbound Legend -->
            <div class="legend-section" v-if="compareDirections">
            <h4 style='padding-bottom: 5px;'>Isochrones</h4>
            <div class="legend-item">
                <div class="legend-line" style="width: 50px; height: 2px; background-color: #ffffff;"></div>
                <span class="legend-label-route">Outbound</span>
            </div>
            <div class="legend-item">
                <div class="legend-line-dashed"></div>
                <span class="legend-label-route">Inbound</span>
            </div>
            </div>

            <div class="legend-section" v-if="showRouteLegend">
            <!-- Time Difference Legend -->
            <h4>Travel Time Difference</h4>
            <h5 style='padding-bottom: 5px;'>(flying along the arrows,<br>vs reverse direction)</h5>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #1a9641; width: 20px; height: 20px;"></div>
                <span class="legend-label-route">20% faster</span>
            </div>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #a6d96a; width: 20px; height: 20px;"></div>
                <span class="legend-label-route">10% faster</span>
            </div>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #ffffbf; width: 20px; height: 20px;"></div>
                <span class="legend-label-route">No difference</span>
            </div>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #fdae61; width: 20px; height: 20px;"></div>
                <span class="legend-label-route">10% slower</span>
            </div>
            <div class="legend-item">
                <div class="legend-color" style="background-color: #d7191c; width: 20px; height: 20px;"></div>
                <span class="legend-label-route">20% slower</span>
            </div>
            
            <!-- Flights per Day Legend -->
            <h4>Flights per Day</h4>
            <div class="legend-item">
                <div class="legend-line" style="width: 50px; height: 2px; background-color: #ffffff;"></div>
                <span class="legend-label-route">1 daily flight</span>
            </div>
            <div class="legend-item">
                <div class="legend-line" style="width: 50px; height: 5px; background-color: #ffffff;"></div>
                <span class="legend-label-route">5 daily flights</span>
            </div>
            <div class="legend-item">
                <div class="legend-line" style="width: 50px; height: 10px; background-color: #ffffff;"></div>
                <span class="legend-label-route">15 daily flights</span>
            </div>
            </div>

            <!-- Wind Legend -->
            <div class="legend-section" v-if="showWind">
            <h4>Jet Stream Winds</h4>
            <h5>(yearly average in km/h at<br>cruising altitude, ~10 km)</h5>
            <div class="wind-ramp">
                <div class="wind-ramp-colours" :style="{ background: windLegendGradient }"></div>
            </div>
            <div class="wind-ramp-labels">
                <span>0</span>
                <span>50</span>
                <span>100</span>
                <span>150</span>
            </div>
            </div>
            </div>
        </div>
    </div>
</template>

<script>
// Import libraries
import mapboxgl from 'mapbox-gl';
import * as turf from '@turf/turf';
// Phone layout (the sidebar is a sheet along the bottom of the screen), and fingers instead of a mouse
import { phone, finger, sidebarPadding, phoneStartZoom } from '../layout.js';
mapboxgl.accessToken = "pk.eyJ1IjoiYW5kd29vIiwiYSI6ImNrMjlnYnNkdTEwMHozaG5wamJvZHJyangifQ.6M4eeri_Ubmo7NedQT7NuQ";

// Wind speed classes for the wind lines and the wind legend: slowest speed in km/h, colour (red, green, blue)
// and opacity. Slow winds are kept faint so that the jet streams stand out.
const windClasses = [
    { from: 0, colour: [80, 112, 160], opacity: 0.4 },
    { from: 25, colour: [66, 120, 185], opacity: 0.6 },
    { from: 50, colour: [52, 140, 220], opacity: 0.85 },
    { from: 75, colour: [60, 190, 250], opacity: 1 },
    { from: 100, colour: [160, 235, 255], opacity: 1 },
    { from: 125, colour: [255, 255, 255], opacity: 1 }
];
const windLegendMax = 150; // km/h, right end of the wind legend

// The streaks that flow along the wind lines are small images that repeat along each line (a line pattern).
// Redrawing the images a little further along on every frame makes the streaks move.
const windStreak = {
    width: 128, // Image size in pixels. It is stretched to the line width, so one repeat is 32x longer than the line is wide
    height: 4,
    tail: 0.65, // Share of the image taken up by the streak, the rest is the gap to the next streak
    track: 0.16 // How visible the line stays between two streaks (0 to 1), which keeps the flow lines readable
};

export default {
    props: {
        sidebarVisible: {
            type: Boolean,
            default: true
        },
        filterDuration: {
            type: Number,
            default: 20
        },
        filterFrequency: {
            type: Number,
            default: 0
        },
        showRouteLegend: {
            type: Boolean,
            default: false
        },
        showWind: {
            type: Boolean,
            default: false
        },
        compareDirections: {
            type: Boolean,
            default: false
        }
    },

    computed: {
        // CSS gradient for the wind legend, one block per wind speed class in the same colours as the wind lines
        windLegendGradient() {
            const stops = windClasses.map((windClass, i) => {
                const to = i + 1 < windClasses.length ? windClasses[i + 1].from : windLegendMax;
                const colour = `rgba(${windClass.colour.join(', ')}, ${windClass.opacity})`;
                return `${colour} ${windClass.from / windLegendMax * 100}% ${to / windLegendMax * 100}%`;
            });
            return `linear-gradient(to right, ${stops.join(', ')})`;
        }
    },

    watch: {
        // The wind streaks are only animated while the wind layer is turned on
        showWind(visible) {
            if (visible) {
                this.startWindAnimation();
            } else {
                this.stopWindAnimation();
            }
        }
    },
    
    data: () => ({ map: null,
        showAirportLegend: true, // Control airport legend visibility
        legendOpen: !phone.matches, // A phone has little room: there the legends start folded away
        geojsonSubset: null, // Store currently filtered routes
    }),
    
    mounted() {
        const map = new mapboxgl.Map({
            container: this.$refs.mapContainer,
            projection: 'globe',
            style: 'mapbox://styles/mapbox/dark-v10',
            center: [-71.224518, 42.213995],
            // A phone starts and goes further out, so that the whole globe fits above the sheet
            zoom: phone.matches ? phoneStartZoom() : 1.7,
            minZoom: phone.matches ? 0.5 : 1.5,
        });
        
        map.on('style.load', () => {
            
            // Keep the globe clear of the sidebar (a phone does that without padding: see --sheet below)
            map.setPadding(sidebarPadding())
            
            map.getStyle().layers.forEach((layer) => {
                if (layer.type === 'symbol') {
                    map.removeLayer(layer.id);
                }
            });
            
            map.setFog({
                color: 'rgb(50, 50, 50)', // Darker lower atmosphere to blend well with a dark basemap
                'high-color': '#1a1a1d', // Very dark upper atmosphere to create a subtle transition
                'horizon-blend': 0.1, // Slightly increase the horizon blend to make the atmosphere feel thicker and more immersive
                'space-color': '#0a0a0a', // Deep black background to match the dark theme
                'star-intensity': 0.15 // Low but noticeable star brightness for a subtle effect
            });
        });
        
        map.on('load', () => {
            
            // Arrow image for the flight direction along the routes: a white arrowhead with a dark outline
            // that points along the line
            const arrowCanvas = document.createElement('canvas');
            arrowCanvas.width = 32;
            arrowCanvas.height = 32;
            const arrow = arrowCanvas.getContext('2d');
            arrow.beginPath();
            arrow.moveTo(8, 6);
            arrow.lineTo(27, 16);
            arrow.lineTo(8, 26);
            arrow.lineTo(13, 16);
            arrow.closePath();
            arrow.lineJoin = 'round';
            arrow.lineWidth = 3;
            arrow.strokeStyle = 'rgba(0, 0, 0, 0.55)';
            arrow.stroke();
            arrow.fillStyle = '#ffffff';
            arrow.fill();
            map.addImage('route-arrow', arrow.getImageData(0, 0, 32, 32), { pixelRatio: 2 });

            // Wind layer: average wind at cruising altitude (250 hPa, ~10 km), where the jet streams are.
            // Each line is the path that the 1991-2020 average wind (NCEP/NCAR Reanalysis) carries air along
            // in one day. The lines are made by scripts/make_wind_lines.py and live in the wind/ folder
            // next to index.html.
            map.addSource('wind-source', {
                type: 'geojson',
                data: new URL(`${import.meta.env.BASE_URL}wind/wind_250hPa.geojson`, window.location.href).href,
                maxzoom: 0, // Keep the whole world in one tile, so the streaks never break at a tile edge
                tolerance: 0 // Do not simplify the lines any further
            });

            // One streak image per wind speed class
            windClasses.forEach((windClass, i) => {
                map.addImage(`wind-streak-${i}`, this.drawWindStreak(windClass, 0));
            });

            map.addLayer({
                id: 'wind-layer',
                type: 'line',
                source: 'wind-source',
                layout: {
                    'line-join': 'round',
                    'visibility': 'none' // Hidden by default
                },
                paint: {
                    // Pick the streak image by the wind speed of the line (property 's', in km/h)
                    'line-pattern': [
                    'step',
                    ['get', 's'],
                    'wind-streak-0',
                    ...windClasses.slice(1).flatMap((windClass, i) => [windClass.from, `wind-streak-${i + 1}`])
                    ],
                    // Faster winds get wider lines, and all lines get wider when zooming in
                    'line-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    1.5, ['interpolate', ['linear'], ['get', 's'], 0, 1, 150, 2.8],
                    6, ['interpolate', ['linear'], ['get', 's'], 0, 2.2, 150, 6.2]
                    ]
                }
            });

            // Airports layer
            map.addSource('airports', {
                type: 'geojson',
                data: 'https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/Airports.geojson'
            });
            
            // Circle portion of symbology
            map.addLayer({
                id: 'airport-points',
                type: 'circle',
                source: 'airports',
                paint: {
                    'circle-color': 'rgba(0, 0, 0, 0.2)', // Color of the points
                    'circle-radius': [
                    'interpolate',
                    ['linear'],
                    ['get', 'Number_of_Routes'],
                    75, 3.5, // Minimum value, size 5
                    275, 13.5 // Maximum value, size 15
                    ],
                    'circle-stroke-color': '#fff', // White border for contrast
                    'circle-stroke-width': 1.5 // Border thickness
                }
            });
            
            // Airplane (✈︎) portion of symbology
            map.addLayer({
                id: 'airport-icon',
                type: 'symbol',
                source: 'airports',
                layout: {
                    'text-field': '✈︎', // The airplane icon as text
                    'text-size': [
                    'interpolate',
                    ['linear'],
                    ['get', 'Number_of_Routes'],
                    75, 5, // Minimum value, size 5
                    275, 25 // Maximum value, size 15
                    ],
                    'text-font': ['Arial Unicode MS Regular'], // A font that should support the airplane icon
                    'text-anchor': 'center', // Center the icon on the circle
                    'text-allow-overlap': true,
                    'text-rotate': -20 // Rotate plane
                },
                paint: {
                    'text-color': '#fff' // White color for the icon
                }
            });
            
            // Airport labels
            map.addLayer({
                id: 'airport-labels',
                type: 'symbol',
                source: 'airports',
                layout: {
                    'text-field': ['get', 'Airport_Code'],
                    'text-size': 12, 
                    'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
                    'text-offset': [1.5, -1.5], // Position the label slightly above and to the right of the point
                    'text-anchor': 'center' // Anchor the label at the bottom of the text
                },
                paint: {
                    'text-color': '#ffffff', // Label text color
                }
            });
            
            // A finger is less exact than a mouse: on a touch screen an airport is picked by tapping
            // anywhere in a larger circle around it, which is not drawn
            if (finger.matches) {
                map.addLayer({
                    id: 'airport-hit',
                    type: 'circle',
                    source: 'airports',
                    paint: {
                        'circle-radius': 22,
                        'circle-opacity': 0
                    }
                });
            }

            // Make airport symbols and label bigger on hover
            map.on('mouseenter', 'airport-points', (e) => {
                
                // Get hovered airport
                const airportCode = e.features[0].properties.Airport_Code;
                
                // Change cursor to pointer
                map.getCanvas().style.cursor = 'pointer';
                
                // Increase size of the hovered point circle
                map.setPaintProperty('airport-points', 'circle-radius', [
                'case',
                ['==', ['get', 'Airport_Code'], airportCode],
                [
                'interpolate',
                ['linear'],
                ['get', 'Number_of_Routes'],
                75, 7.5,  // Hover size
                275, 18.5
                ],
                [
                'interpolate',
                ['linear'],
                ['get', 'Number_of_Routes'],
                75, 3.5,  // Original size
                275, 13.5
                ]
                ]);
                
                // Increase size of the hovered icon
                map.setLayoutProperty('airport-icon', 'text-size', [
                'case',
                ['==', ['get', 'Airport_Code'], airportCode],
                [
                'interpolate',
                ['linear'],
                ['get', 'Number_of_Routes'],
                75, 10,  // Hover size
                275, 35
                ],
                [
                'interpolate',
                ['linear'],
                ['get', 'Number_of_Routes'],
                75, 5,  // Original size
                275, 25
                ]
                ]);
                
                // Increase size of the hovered label
                map.setLayoutProperty('airport-labels', 'text-size', [
                'case',
                ['==', ['get', 'Airport_Code'], airportCode],
                16,  // Increased size on hover
                12   // Original size
                ]);
            });
            
            map.on('mouseleave', 'airport-points', () => {
                // Reset cursor to default
                map.getCanvas().style.cursor = '';
                
                // Reset size of all airport points
                map.setPaintProperty('airport-points', 'circle-radius', [
                'interpolate',
                ['linear'],
                ['get', 'Number_of_Routes'],
                75, 3.5,
                275, 13.5
                ]);
                
                // Reset size of all airport icons
                map.setLayoutProperty('airport-icon', 'text-size', [
                'interpolate',
                ['linear'],
                ['get', 'Number_of_Routes'],
                75, 5,
                275, 25
                ]);
                
                // Reset size of all labels
                map.setLayoutProperty('airport-labels', 'text-size', 12);
            });
        });
        
        // Handle selection of airport (with a finger: of the airports within reach of the tap, the nearest)
        map.on('click', finger.matches ? 'airport-hit' : 'airport-points', (e) => {
            
            const distanceToClick = (feature) => map.project(feature.geometry.coordinates).dist(e.point);
            const airport = finger.matches
            ? e.features.reduce((nearest, feature) => distanceToClick(feature) < distanceToClick(nearest) ? feature : nearest)
            : e.features[0];

            // Get the Airport_Code of the clicked point
            const airportCode = airport.properties.Airport_Code;
            
            // Emit details to App to change header on Sidebar
            this.$emit('select-airport', {
                selected: true,
                airportCode: airportCode,
                airportName: airport.properties.Name
            });
            
            // Hide the airport legend and points
            this.showAirportLegend = false;
            
            map.setLayoutProperty('airport-points', 'visibility', 'none');
            map.setLayoutProperty('airport-icon', 'visibility', 'none');
            map.setLayoutProperty('airport-labels', 'visibility', 'none');
            if (map.getLayer('airport-hit')) {
                map.setLayoutProperty('airport-hit', 'visibility', 'none');
            }
            
            // Get URLs for the GeoJSON data for selected airport
            const routesURL = `https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/${airportCode}_lines_reduced.geojson`;
            const outputExtentURL = `https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/${airportCode}_output_extent.geojson`;
            const pointsURL = `https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/${airportCode}_flight_routes.geojson`;
            const departingIsoURL = `https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/${airportCode}_Departing_Isochrone_Contours.geojson`;
            const arrivingIsoURL = `https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/${airportCode}_Arriving_Isochrone_Contours.geojson`;
            const departingPolygon = `https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/${airportCode}_Departing_Isochrone_Polygons.geojson`;
            const arrivingPolygon = `https://raw.githubusercontent.com/andrewcding/GeoJSON-Data/refs/heads/main/Airport%20Isochrones/${airportCode}_Arriving_Isochrone_Polygons.geojson`;
            
            // Remove existing layers and sources to avoid duplicates
            const layersToRemove = ['points-labels', 'points-dest', 'routes', 'output-extent', 'departing-isochrones', 
            'arriving-isochrones', 'arriving-isochrones-labels', 'departing-isochrones-labels', 'routes-hover', 'plane_points',
            'departing-polygons', 'arriving-polygons', 'arriving-isochrones-compare', 'routes-arrows'];
            
            layersToRemove.forEach((id) => {
                if (map.getLayer(id)) {
                    map.removeLayer(id);
                }
            });
            
            const sourcesToRemove = ['points', 'routes', 'output-extent', 'departing-iso', 'arriving-iso', 'plane_points', 'departing-poly', 'arriving-poly'];
            sourcesToRemove.forEach((id) => {
                if (map.getSource(id)) {
                    map.removeSource(id);
                }
            });
            
            // Fetch routes
            fetch(routesURL)
            .then((response) => response.json())
            .then((geojson) => {
                this.geojson = geojson;
                
                // Emit routes geojson to populate table on Sidebar
                this.$emit('routes-loaded', geojson);
                
                map.addSource('routes', {
                    type: 'geojson',
                    data: geojson
                });
                
                // Add the GeoJSON source and line layer for the routes
                map.addLayer({
                    id: 'routes',
                    type: 'line',
                    source: 'routes',
                    paint: {
                        'line-color': '#ffffff',
                        'line-width': 1
                    }
                });
                
                // Add a hover effect layer for routes
                map.addLayer({
                    id: 'routes-hover',
                    type: 'line',
                    source: 'routes',
                    paint: {
                        'line-color': '#ffffff',  // Keep the same color
                        'line-width': 4,          // Make the line thicker to emphasize it
                        'line-opacity': [
                        "case",
                        ["boolean", ["feature-state", "hover"], false],
                        1,
                        0
                        ]
                    }
                });
                
                // Arrows along the routes that show the direction of flight. The routes are drawn from the
                // selected airport to the destination, so the arrows point away from it for outbound flights.
                // The Sidebar turns them around for inbound flights.
                map.addLayer({
                    id: 'routes-arrows',
                    type: 'symbol',
                    source: 'routes',
                    layout: {
                        'symbol-placement': 'line',
                        'symbol-spacing': 90,
                        'icon-image': 'route-arrow',
                        'icon-size': ['interpolate', ['linear'], ['zoom'], 1.5, 0.75, 6, 1.05],
                        'icon-rotation-alignment': 'map',
                        'icon-padding': 1
                    }
                });

                // Track the feature currently hovered
                let hoveredRouteId = null;
                
                // Highlight a route and show its popup (the mouse over it, or a finger tapping it)
                const showRoute = (route, lngLat) => {
                    // Change the cursor to a pointer
                    map.getCanvas().style.cursor = 'pointer';
                    
                    // Get the feature ID of the hovered route
                    if (route) {
                        if (hoveredRouteId !== null) {
                            map.setFeatureState(
                            { source: 'routes', id: hoveredRouteId },
                            { hover: false }
                            );
                        }
                        hoveredRouteId = route.id;
                        
                        // Set the hover state for the route
                        map.setFeatureState(
                        { source: 'routes', id: hoveredRouteId },
                        { hover: true }
                        );
                        
                        // Create a popup with relevant information
                        const properties = route.properties;
                        
                        // Determine the correct duration to display
                        const isDeparting = this.map.getLayoutProperty('arriving-isochrones', 'visibility') === 'none';
                        const durationInMinutes = isDeparting ? properties.Duration__minutes_ : properties.Reverse_Duration__minutes_;
                        
                        // The route is written in the direction that is shown
                        const routeTitle = isDeparting
                        ? `${properties.Departure_Airport} → ${properties.Destination_Code} (${properties.Destination_Name})`
                        : `${properties.Destination_Code} (${properties.Destination_Name}) → ${properties.Departure_Airport}`;

                        let popupContent = '';
                        
                        // If duration difference is toggled
                        if (this.showRouteLegend) {
                            const durationDifference = properties.Duration__minutes_ - properties.Reverse_Duration__minutes_;
                            
                            // Convert duration difference to hours and minutes
                            const absMinutes = Math.abs(durationDifference);
                            const diffHours = Math.floor(absMinutes / 60);
                            const diffMinutes = absMinutes % 60;
                            
                            let durationDiffString = '';
                            if (diffHours > 0) {
                                durationDiffString += `${diffHours}h`;
                            }
                            if (diffMinutes > 0 || diffHours === 0) { // Ensure minutes are always shown, even if hours are 0
                                durationDiffString += `${diffMinutes}m`;
                            }
                            
                            let fasterOrSlower;
                            if (isDeparting) {
                                // Determine if the route is faster or slower
                                fasterOrSlower = durationDifference < 0 ? 'faster than' : 'slower than';
                            } else {
                                // Determine if the route is faster or slower
                                fasterOrSlower = durationDifference < 0 ? 'slower than' : 'faster than';
                            }
                            
                            let flightsPerDay;
                            if (properties.Flights_per_Day == 0) {
                                flightsPerDay = 'subweekly flights'
                            } else if (properties.Flights_per_Day == null) {
                                flightsPerDay = 'Route currently not operating'
                            } else if (properties.Flights_per_Day == 1){
                                flightsPerDay = properties.Flights_per_Day + " flight per day"
                            } else {
                                flightsPerDay = properties.Flights_per_Day + " flights per day"
                            }
                            
                            popupContent = `
                                <div style="font-family: 'Open Sans', sans-serif; font-size: 13px; color: rgb(44, 62, 80);">
                                    ${routeTitle}
                                    <br>
                                    Duration Difference: ${durationDiffString} ${fasterOrSlower} reverse direction
                                    <br>
                                    Frequency: ${flightsPerDay}
                                </div>
                                           `;
                        } else { // Default case
                            // Convert a duration in minutes to hours and minutes
                            const formatDuration = (duration) => {
                                const hours = Math.floor(duration / 60);
                                const minutes = duration % 60;

                                let durationString = '';
                                if (hours > 0) {
                                    durationString += `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
                                }
                                if (minutes > 0) {
                                    if (hours > 0) {
                                        durationString += ' ';
                                    }
                                    durationString += `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
                                }
                                return durationString;
                            };

                            // When both directions are compared, show the duration of each direction
                            const durationLines = this.compareDirections
                            ? `Outbound: ${formatDuration(properties.Duration__minutes_)}<br>Inbound: ${formatDuration(properties.Reverse_Duration__minutes_)}`
                            : `Duration: ${formatDuration(durationInMinutes)}`;

                            let flightsPerDay;
                            if (properties.Flights_per_Day == 0) {
                                flightsPerDay = 'subweekly flights'
                            } else if (properties.Flights_per_Day == null) {
                                flightsPerDay = 'Route currently not operating'
                            } else if (properties.Flights_per_Day == 1){
                                flightsPerDay = properties.Flights_per_Day + " flight per day"
                            } else {
                                flightsPerDay = properties.Flights_per_Day + " flights per day"
                            }
                            
                            // Default popup content
                            popupContent = `
                                <div style="font-family: 'Open Sans', sans-serif; font-size: 13px; color: rgb(44, 62, 80);">
                                    ${this.compareDirections ? routeTitle.replace('→', '⇄') : routeTitle}
                                    <br>
                                    ${durationLines}
                                    <br>
                                    Frequency: ${flightsPerDay}
                                </div>
                            `;
                        }
                        
                        // Ensure there's only one popup at a time
                        if (window.currentPopup) {
                            window.currentPopup.remove();
                        }
                        
                        // Create a new popup
                        window.currentPopup = new mapboxgl.Popup({
                            closeButton: false,
                            closeOnClick: false
                        })
                        .setLngLat(lngLat)
                        .setHTML(popupContent)
                        .addTo(map);
                    }
                };

                // Mouse enter event for highlighting the route (uses routes-hover because it is wider)
                map.on('mouseenter', 'routes-hover', (e) => showRoute(e.features[0], e.lngLat));
                
                // Remove the highlighting and the popup
                const hideRoute = () => {
                    if (hoveredRouteId !== null) {
                        map.setFeatureState(
                        { source: 'routes', id: hoveredRouteId },
                        { hover: false }
                        );
                    }
                    hoveredRouteId = null;
                    
                    // Reset the cursor style
                    map.getCanvas().style.cursor = '';
                    
                    // Remove the popup
                    if (window.currentPopup) {
                        window.currentPopup.remove();
                        window.currentPopup = null;
                    }
                };

                // Mouse leave event to remove highlighting
                map.on('mouseleave', 'routes-hover', hideRoute);

                // A finger does not hover, and is less exact than a mouse: on a touch screen a tap shows the
                // popup of the route nearest to it (looked for a little further out each time, up to 18
                // pixels away), and a tap away from every route takes the popup away
                if (finger.matches) {
                    map.on('click', (e) => {
                        let route = null;
                        for (let reach = 2; reach <= 18 && !route && map.getLayer('routes'); reach += 4) {
                            route = map.queryRenderedFeatures(
                            [[e.point.x - reach, e.point.y - reach], [e.point.x + reach, e.point.y + reach]],
                            { layers: ['routes'] }
                            )[0];
                        }
                        if (route) {
                            showRoute(route, e.lngLat);
                        } else {
                            hideRoute();
                        }
                    });
                }
            })
            .catch((error) => console.error('Error fetching GeoJSON:', error));
            
            // Add the GeoJSON source and polygon layer for the output extent
            map.addSource('output-extent', {
                type: 'geojson',
                data: outputExtentURL
            });
            map.addLayer({
                id: 'output-extent',
                type: 'fill',
                source: 'output-extent',
                paint: {
                    'fill-color': 'rgba(255, 255, 255, 0.1)', // Very transparent white fill
                    'fill-outline-color': '#000000' // Solid black border
                }
            });
            
            // Add the GeoJSON source and circle layer for the points
            map.addSource('points', {
                type: 'geojson',
                data: pointsURL
            });
            map.addLayer({
                id: 'points-dest',
                type: 'circle',
                source: 'points',
                paint: {
                    'circle-color': '#ffffff', // White color
                    'circle-radius': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    2, 1.5,
                    10, 5,
                    ],
                    'circle-stroke-color': '#000', // Black border for contrast
                    'circle-stroke-width': 1.0 // Border thickness
                }
            });
            
            map.addLayer({
                id: 'points-labels',
                type: 'symbol',
                source: 'points',
                layout: {
                    'text-field': ['get', 'Destination_Code'],
                    'text-size': 12,
                    'text-font': ['Open Sans Bold', 'Arial Unicode MS Regular'], // Supported fonts
                    'text-anchor': 'top',
                    'text-offset': [1, -1.5], // Adjust label position
                    'text-allow-overlap': true // Allow overlap
                },
                paint: {
                    'text-color': '#FFFFFF', // White text color
                    'text-halo-color': '#000000', // Black halo for background effect
                    'text-halo-width': 1, // Halo width
                    'text-opacity': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    3, 0, // Hide or show labels based on zoom
                    3.5, 1 
                    ]
                }
            });
            
            
            // Add the GeoJSON source and line layer for the departing isochrone contours
            map.addSource('departing-iso', {
                type: 'geojson',
                data: departingIsoURL
            });
            
            map.addSource('arriving-iso', {
                type: 'geojson',
                data: arrivingIsoURL
            });
            
            // Define colour scale for isochrones
            function getColorScale(propertyName) {
                return [
                'interpolate',
                ['linear'],
                ['to-number', ['get', propertyName]],
                60, '#fde725',    // Yellow
                120, '#dce319',   // Bright yellow-green
                180, '#b6de2b',   // Yellow-green
                240, '#6ece58',   // Light green
                300, '#35b779',   // Green
                360, '#1f9e89',   // Greenish teal
                420, '#26828e',   // Teal
                480, '#31688e',   // Blue
                540, '#3e4989',   // Blue-purple
                600, '#482777',   // Purple
                660, '#440154',   // Dark purple
                ];
            }
            
            map.addLayer({
                id: 'departing-isochrones',
                type: 'line',
                source: 'departing-iso',
                paint: {'line-color': getColorScale('Contour'),
                'line-width': 2 
            },
        });
        
        map.addLayer({
            id: 'departing-isochrones-labels',
            type: 'symbol',
            source: 'departing-iso',
            layout: {
                'text-field': ['concat', ['to-string', ['/', ['get', 'Contour'], 60]],
                ['case',
                ['==', ['to-number', ['get', 'Contour']], 60],
                ' hr',
                ' hrs'
                ]],
                'text-font': ['Open Sans Bold'],
                'text-size': [
                "interpolate",
                ["linear"],
                ["zoom"],
                2, 8, // At zoom level 3, text size is 10
                10, 20 // At zoom level 10, text size is 16
                ],
                'symbol-placement': 'line',
                'symbol-spacing': 400,
            },
            'paint': {
                'text-color': '#fff', // White text color
                'text-halo-color': '#494847', // Grey halo for background effect
                'text-halo-width': 2.5, // Halo width
            }
        });
        
        map.addLayer({
            id: 'arriving-isochrones',
            type: 'line',
            source: 'arriving-iso',
            paint: {'line-color': getColorScale('Contour'),
            'line-width': 2 
        },
        'layout': {
            'visibility': 'none' // Hidden by default
        },
    });
    
    map.addLayer({
        id: 'arriving-isochrones-labels',
        type: 'symbol',
        source: 'arriving-iso',
        layout: {
            'visibility': 'none',
            'text-field': ['concat', ['to-string', ['/', ['get', 'Contour'], 60]],
            ['case',
            ['==', ['to-number', ['get', 'Contour']], 60],
            ' hr',
            ' hrs'
            ]],
            'text-font': ['Open Sans Bold'],
            'text-size': [
                "interpolate",
                ["linear"],
                ["zoom"],
                2, 8, // At zoom level 3, text size is 10
                10, 20 // At zoom level 10, text size is 16
                ],
            'symbol-placement': 'line',
            'symbol-spacing': 400,
        },
        'paint': {
            'text-color': '#fff', // White text color
            'text-halo-color': '#494847', // Grey halo for background effect
            'text-halo-width': 2.5, // Halo width
        }
    });
    
    // Dashed inbound isochrones, shown on top of the outbound ones when both directions are compared
    map.addLayer({
        id: 'arriving-isochrones-compare',
        type: 'line',
        source: 'arriving-iso',
        paint: {
            'line-color': getColorScale('Contour'),
            'line-width': 2,
            'line-dasharray': [2, 2]
        },
        layout: {
            'visibility': 'none' // Hidden by default
        },
    });

    map.addSource('departing-poly', {
        type: 'geojson',
        data: departingPolygon
    });
    
    map.addSource('arriving-poly', {
        type: 'geojson',
        data: arrivingPolygon
    });
    
    map.addLayer({
        id: 'departing-polygons',
        type: 'fill',
        source: 'departing-poly',
        paint: {
            'fill-color': getColorScale('ContourMax'),
            'fill-opacity': 0.2  // Semi-transparent polygons
        },
        layout: {
            'visibility': 'none' // Hidden by default
        },
    });
    
    map.addLayer({
        id: 'arriving-polygons',
        type: 'fill',
        source: 'arriving-poly',
        paint: {
            'fill-color': getColorScale('ContourMax'),
            'fill-opacity': 0.2  // Semi-transparent polygons
        },
        layout: {
            'visibility': 'none' // Hidden by default
        },
    });
    
});

this.map = map;
},

unmounted() {
    this.stopWindAnimation();
    this.map.remove();
    this.map = null;
},

methods: {
    // On a phone a tap on the title of a legend folds it away or opens it (on a computer it is always open)
    toggleLegend() {
        if (phone.matches) {
            this.legendOpen = !this.legendOpen;
        }
    },

    // Draw the streak image of one wind speed class. The streak fades in from its tail to its head,
    // and offset (0 to 1) moves it along the image.
    drawWindStreak(windClass, offset) {
        const { width, height, tail, track } = windStreak;
        const data = new Uint8ClampedArray(width * height * 4);

        for (let x = 0; x < width; x++) {
            // Position within one repeat: 0 is the start of the gap, 1 is the head of the streak
            const position = (((x / width - offset) % 1) + 1) % 1;
            const brightness = position < 1 - tail ? 0 : Math.pow((position - (1 - tail)) / tail, 1.6);
            const alpha = (track + (1 - track) * brightness) * windClass.opacity;

            for (let y = 0; y < height; y++) {
                const i = (y * width + x) * 4;
                data[i] = windClass.colour[0];
                data[i + 1] = windClass.colour[1];
                data[i + 2] = windClass.colour[2];
                data[i + 3] = Math.round(alpha * 255);
            }
        }
        return { width, height, data };
    },

    // Move the streaks along the wind lines by redrawing their images about 30 times per second
    startWindAnimation() {
        this.stopWindAnimation();
        const start = performance.now();
        let lastDraw = 0;
        let nudge = false;

        const frame = (now) => {
            this.windAnimation = requestAnimationFrame(frame);
            if (now - lastDraw < 30) {
                return; // Skip frames in between, 30 redraws per second look smooth and are half the work
            }
            lastDraw = now;

            const seconds = (now - start) / 1000;
            windClasses.forEach((windClass, i) => {
                // Faster winds move faster: about 0.06 repeats per second for the slowest class, 0.33 for the fastest
                const repeatsPerSecond = (windClass.from + 25) / 450;
                this.map.updateImage(`wind-streak-${i}`, this.drawWindStreak(windClass, seconds * repeatsPerSecond));
            });

            // On the globe, Mapbox keeps the drawn layers in a cache that is only refreshed when the style
            // changes. Nudging a paint property makes it redraw the lines with the new streak images.
            nudge = !nudge;
            this.map.setPaintProperty('wind-layer', 'line-opacity', nudge ? 1 : 0.999, { validate: false });
        };
        this.windAnimation = requestAnimationFrame(frame);
    },

    stopWindAnimation() {
        cancelAnimationFrame(this.windAnimation);
        this.windAnimation = null;
    },

    // On clicking the reset button on sidebar
    resetMapInternal() {
        // Show the 'airport-points' layer and legend
        this.map.setLayoutProperty('airport-points', 'visibility', 'visible');
        this.map.setLayoutProperty('airport-icon', 'visibility', 'visible');
        this.map.setLayoutProperty('airport-labels', 'visibility', 'visible');
        if (this.map.getLayer('airport-hit')) {
            this.map.setLayoutProperty('airport-hit', 'visibility', 'visible');
        }
        
        this.showAirportLegend = true;
        
        // Remove additional layers and sources
        const layersToRemove = ['points-labels', 'points-dest', 'routes', 'output-extent', 
        'departing-isochrones', 'arriving-isochrones', 'arriving-isochrones-labels', 'departing-isochrones-labels',
        'routes-hover', 'plane_points', 'departing-polygons', 'arriving-polygons', 'arriving-isochrones-compare', 'routes-arrows'];
        layersToRemove.forEach((id) => {
            if (this.map.getLayer(id)) {
                this.map.removeLayer(id);
            }
        });
        const sourcesToRemove = ['points', 'routes', 'output-extent', 'departing-iso', 'arriving-iso', 'plane_points', 'departing-poly', 'arriving-poly'];
        sourcesToRemove.forEach((id) => {
            if (this.map.getSource(id)) {
                this.map.removeSource(id);
            }
        });
        
        this.map.setLayoutProperty('wind-layer', 'visibility', 'none'); // Turn off wind layer
        this.durationFilter = 20; // Reset filter value
        this.geojsonSubset = null;
        this.$emit('reset-filter');
    },
    
    // Filter routes on map based on duration and frequency sliders on Sidebar
    filterRoutes(duration, frequency) {
        // Convert the duration from hours to minutes
        const durationInMinutes = duration * 60;
        
        const filteredGeojson = {
            ...this.geojson,
            features: this.geojson.features.filter((feature) => {
                const isDeparting = this.map.getLayoutProperty('arriving-isochrones', 'visibility') === 'none';
                const featureDuration = isDeparting
                ? feature.properties.Duration__minutes_
                : feature.properties.Reverse_Duration__minutes_;
                
                const featureFrequency = feature.properties.Flights_per_Day
                
                return featureDuration <= durationInMinutes && featureFrequency >= frequency;
            })
        };
        // Update map layer, table, and animation spaces based on current filters
        this.map.getSource('routes').setData(filteredGeojson);
        this.$emit('routes-loaded', filteredGeojson);
        this.geojsonSubset = filteredGeojson
    },
    
    // Animates flight routes when animate button is clicked on Sidebar

    //  ------------------------------------------------------------
    //  Code generated by: ChatGPT, OpenAI
    //  Date of generation: 2024-12-02
    //  Purpose: Adapt code from Mapbox example to animate routes to fit to my needs,
    //           help create cases for routes that cross over IDL
    //  Prompt: Several various iterations for different parts of the code.
    //  ------------------------------------------------------------

    animateRoutes() {
        const isDeparting = this.map.getLayoutProperty('arriving-isochrones', 'visibility') === 'none';
        const durationProperty = isDeparting ? 'Duration__minutes_' : 'Reverse_Duration__minutes_';
        const secondsPerHour = 1; // Animation duration in seconds per hour
        const pointsPerSecond = 10; // Number of frames per second
        
        let flattenedFeatures;
        
        // If there is currently a filter, animate over the filtered routes
        if (this.geojsonSubset) {
            // Handle MultiLineString by flattening to LineString features
            flattenedFeatures = this.geojsonSubset.features.flatMap((feature, index) => {
                if (feature.geometry.type === 'MultiLineString') {
                    let mergedCoordinates;
                    // Handle case for routes going west over the IDL
                    if(
                    feature.properties.Departure_Airport == 'NRT' ||
                    feature.properties.Departure_Airport == 'ICN' ||
                    feature.properties.Departure_Airport == 'SYD' ||
                    feature.properties.Departure_Airport == 'HKG' ||
                    feature.properties.Departure_Airport == 'BKK' ||
                    feature.properties.Departure_Airport == 'SIN'
                    ) {
                        const mergedCoordinates = feature.geometry.coordinates[0].concat(feature.geometry.coordinates[1]);
                        return {
                            type: 'Feature',
                            properties: { ...feature.properties, routeIndex: index },
                            geometry: { type: 'LineString', coordinates: mergedCoordinates },
                        };
                    } else 
                    // Handle case for routes going east over the IDL
                    {
                        const coords1 = feature.geometry.coordinates[0];
                        const coords2 = feature.geometry.coordinates[1];
                        
                        // Determine the correct direction and concatenate accordingly
                        if (coords1[coords1.length - 1][0] < coords2[0][0]) {
                            // If the last point of the first line is less than the first point of the second, concatenate normally
                            mergedCoordinates = coords1.concat(coords2);
                        } else {
                            // Otherwise, reverse the order to ensure continuity across the IDL
                            mergedCoordinates = coords2.concat(coords1);
                        }
                        // Ensure continuity across IDL by adjusting the longitude values if needed
                        mergedCoordinates = mergedCoordinates.map(([lon, lat]) => {
                            if (lon < -180) {
                                return [lon + 360, lat];
                            } else if (lon > 180) {
                                return [lon - 360, lat];
                            } else {
                                return [lon, lat];
                            }
                        });
                    }
                    return {
                        type: 'Feature',
                        properties: { ...feature.properties, routeIndex: index },
                        geometry: { type: 'LineString', coordinates: mergedCoordinates },
                    };
                } else if (feature.geometry.type === 'LineString') {
                    return { ...feature, properties: { ...feature.properties, routeIndex: index } };
                } else {
                    console.warn(`Unsupported geometry type: ${feature.geometry.type}`);
                    return [];
                }
            });
        } else { // Default case, run animation over all routes
            // Handle MultiLineString by flattening to LineString features
            flattenedFeatures = this.geojson.features.flatMap((feature, index) => {
                if (feature.geometry.type === 'MultiLineString') {
                    let mergedCoordinates;
                    // Handle case from going west over the IDL
                    if(
                    feature.properties.Departure_Airport == 'NRT' ||
                    feature.properties.Departure_Airport == 'ICN' ||
                    feature.properties.Departure_Airport == 'SYD' ||
                    feature.properties.Departure_Airport == 'HKG' ||
                    feature.properties.Departure_Airport == 'BKK' ||
                    feature.properties.Departure_Airport == 'SIN'
                    ) {
                        const mergedCoordinates = feature.geometry.coordinates[0].concat(feature.geometry.coordinates[1]);
                        return {
                            type: 'Feature',
                            properties: { ...feature.properties, routeIndex: index },
                            geometry: { type: 'LineString', coordinates: mergedCoordinates },
                        };
                    } else 
                    // Handle case going east over the IDL
                    {
                        const coords1 = feature.geometry.coordinates[0];
                        const coords2 = feature.geometry.coordinates[1];
                        
                        // Determine the correct direction and concatenate accordingly
                        if (coords1[coords1.length - 1][0] < coords2[0][0]) {
                            // If the last point of the first line is less than the first point of the second, concatenate normally
                            mergedCoordinates = coords1.concat(coords2);
                        } else {
                            // Otherwise, reverse the order to ensure continuity across the IDL
                            mergedCoordinates = coords2.concat(coords1);
                        }
                        // Ensure continuity across IDL by adjusting the longitude values if needed
                        mergedCoordinates = mergedCoordinates.map(([lon, lat]) => {
                            if (lon < -180) {
                                return [lon + 360, lat];
                            } else if (lon > 180) {
                                return [lon - 360, lat];
                            } else {
                                return [lon, lat];
                            }
                        });
                    }
                    return {
                        type: 'Feature',
                        properties: { ...feature.properties, routeIndex: index },
                        geometry: { type: 'LineString', coordinates: mergedCoordinates },
                    };
                } else if (feature.geometry.type === 'LineString') {
                    return { ...feature, properties: { ...feature.properties, routeIndex: index } };
                } else {
                    console.warn(`Unsupported geometry type: ${feature.geometry.type}`);
                    return [];
                }
            });
        }
        
        // Define plane points geojson
        const planePoints = {
            type: 'FeatureCollection',
            features: flattenedFeatures.map((feature) => ({
                type: 'Feature',
                properties: { routeIndex: feature.properties.routeIndex, duration: feature.properties[durationProperty] },
                geometry: {
                    type: 'Point',
                    coordinates: feature.geometry.coordinates[0], // Start at the first coordinate
                },
            })),
        };
        
        // Precompute arcs for all routes
        const lineArcs = flattenedFeatures.map((route, idx) => {
            const lineDistance = turf.length(route);
            const durationMinutes = route.properties[durationProperty];
            const steps = (durationMinutes / 60) * pointsPerSecond * secondsPerHour;
            
            const arc = [];
            if (lineDistance > 0 && steps > 0) {
                for (let i = 0; i < lineDistance; i += lineDistance / steps) {
                    const segment = turf.along(route, i);
                    arc.push(segment.geometry.coordinates);
                }
                // Ensure the last coordinate of the line is included
                arc.push(route.geometry.coordinates[route.geometry.coordinates.length - 1]);
            }
            // Reverse the arc if inbound flight
            return isDeparting ? arc : arc.reverse();
        });
        
        // Add a single source for all animated points
        if (!this.map.getSource('plane_points')) {
            this.map.addSource('plane_points', {
                type: 'geojson',
                data: planePoints,
            });
            
            this.map.addLayer({
                id: 'plane_points',
                type: 'circle',
                source: 'plane_points',
                paint: {
                    'circle-radius': 6,
                    'circle-color': '#ff0000',
                    'circle-opacity': 0.8,
                },
            });
        }
        
        let frame = 0;
        
        // Step over animation
        const animate = () => {
            let active = false;
            
            planePoints.features.forEach((feature, index) => {
                const durationMinutes = feature.properties.duration;
                const totalSteps = (durationMinutes / 60) * pointsPerSecond * secondsPerHour;
                
                // Ensure the last point is reached
                if (frame <= totalSteps && lineArcs[index][frame]) {
                    feature.geometry.coordinates = lineArcs[index][frame];
                    active = true; // Keep animating while at least one point is active
                } else if (frame > totalSteps) {
                    feature.geometry.coordinates = lineArcs[index][lineArcs[index].length - 1];
                }
            });
            
            // Update the source in one operation
            this.map.getSource('plane_points').setData(planePoints);
            
            if (active) {
                frame++;
                requestAnimationFrame(animate);
            }
        };
        
        animate();
    },
}

};
</script>

<style>
.map-container {
    flex: 1;
    transition: width 0.3s ease; /* Smooth transition */
    height: 100vh; /* Full-height map */
    height: 100dvh; /* On a phone: the height that is left once the browser's own bars are up */
}
.map-legend {
    position: absolute;
    bottom: 20px;
    right: 20px;
    background-color: rgba(35, 55, 75, 0.9);
    color: #ffffff;
    padding: 10px;
    border-radius: 8px;
    font-family: monospace;
    z-index: 1;
}

/* Space between two parts of the legend */
.legend-section + .legend-section {
    padding-top: 6px;
}

/* Dashed line for the inbound isochrones */
.legend-line-dashed {
    width: 50px;
    border-top: 2px dashed #ffffff;
}

/* Wind legend: the colours sit on a dark strip so they look like they do on the map */
.wind-ramp {
    width: 180px;
    height: 12px;
    margin-top: 8px;
    border-radius: 3px;
    background-color: #1c1c1c;
    overflow: hidden;
}

.wind-ramp-colours {
    width: 100%;
    height: 100%;
}

/* Labels sit under 0, 50, 100 and 150 km/h on the ramp */
.wind-ramp-labels {
    position: relative;
    width: 180px;
    height: 16px;
    margin-top: 3px;
    font-size: 12px;
}

.wind-ramp-labels span {
    position: absolute;
    transform: translateX(-50%);
}
.wind-ramp-labels span:nth-child(1) { left: 0; transform: none; }
.wind-ramp-labels span:nth-child(2) { left: 33.33%; }
.wind-ramp-labels span:nth-child(3) { left: 66.67%; }
.wind-ramp-labels span:nth-child(4) { left: auto; right: 0; transform: none; }

.legend-item {
    display: flex;
    align-items: center;
    margin-bottom: 8px;
}

#airport-legend .legend-item {
    display: flex; /* Use flexbox to align items */
    align-items: center; /* Vertically align symbol and label */
    justify-content: space-between; /* Space between symbol and label */
    margin-bottom: 8px;
}

.legend-symbol {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    border: 2px solid #ffffff;
    margin-right: 10px;
}

.legend-icon {
    font-size: 14px;
    color: #ffffff;
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
}

.legend-label-route {
    font-size: 12px;
    padding-left: 5px;
}

.legend-label-airport {
    font-size: 12px;
}

/* The mark that says a legend is folded away or open: only on a phone */
.legend-fold {
    display: none;
}

/* Phone: the sheet is along the bottom, so the legends move to the top, folded away until their title is
   tapped, and the Mapbox logo and credits sit just above the sheet (App.vue sets --sheet to its height) */
@media (max-width: 700px) {
    .map-legend {
        top: 10px;
        right: 10px;
        bottom: auto;
        max-height: calc(100vh - var(--sheet, 0px) - 64px); /* Ends above the Mapbox credits */
        max-height: calc(100dvh - var(--sheet, 0px) - 64px);
        overflow-y: auto;
    }

    .map-legend.folded {
        padding: 4px 10px;
    }

    /* Smaller type and less air than on a computer */
    .legend-title {
        font-size: 16px;
        cursor: pointer;
    }

    .map-legend.folded .legend-title {
        font-size: 15px;
    }

    .map-legend h4 {
        font-size: 13px;
    }

    .map-legend h5 {
        font-size: 11px;
    }

    .map-legend .legend-item {
        margin-bottom: 5px;
    }

    .wind-ramp,
    .wind-ramp-labels {
        width: 150px;
    }

    .legend-fold {
        display: inline;
        font-size: 14px;
    }

    /* (base.css gives every element a position of its own, which takes the box that holds the logo and
       the credits out of the map's frame: here it goes back into it) */
    .map-container .mapboxgl-control-container {
        position: static;
    }

    /* The sheet covers the bottom of the screen, --sheet pixels of it (App.vue). The whole map slides up by
       half of that, which puts the middle of the map in the middle of what the sheet leaves free: half of
       what is covered is then out of sight above the screen, and the other half is under the sheet.
       (Padding the map instead makes Mapbox leave a ring around the globe unpainted under a tall sheet.) */
    .map-container {
        transform: translateY(calc(var(--sheet, 0px) / -2));
        transition: transform 0.3s ease-in-out; /* In step with the sheet */
    }

    /* The Mapbox logo and credits sit just above the sheet */
    .map-container .mapboxgl-ctrl-bottom-left,
    .map-container .mapboxgl-ctrl-bottom-right {
        bottom: calc(var(--sheet, 0px) / 2);
        transition: bottom 0.3s ease-in-out;
    }

    /* While a finger slides the sheet (Sidebar.vue), the map, the logo and the credits follow it at once */
    .sheet-sliding .map-container,
    .sheet-sliding .map-container .mapboxgl-ctrl-bottom-left,
    .sheet-sliding .map-container .mapboxgl-ctrl-bottom-right {
        transition: none;
    }
}

</style>