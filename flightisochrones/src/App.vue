<script>

// Import other components
import Map from './components/Map.vue';
import Sidebar from './components/Sidebar.vue';
import AttributionModal from './components/AttributionModal.vue';

// Import .css file for Mapbox styling
import 'mapbox-gl/dist/mapbox-gl.css';

// Phone layout: the sidebar is a sheet along the bottom of the screen
import { phone, sidebarPadding, sheetCover } from './layout.js';

export default {
  components: {
    Map,
    Sidebar,
    AttributionModal,
  },
  data: () => ({
    // Intialize all variables
    headerText: 'Flight Isochrones ✈', // Default Header
    selectedAirportCode: '',
    selectedAirportName: '',
    sidebarVisible: true, // Sidebar visibility state
    selectedAirport: false, // Airport selection state
    showTable: false, // Table opened state
    filterDuration: 20, // Default filter values
    filterFrequency: 0,
    routes: null,
    showAttributionModal: false,
    showRouteLegend: false,
    showWind: false,
    compareDirections: false,
  }),
  mounted() {
    // Follow the height of the sheet on a phone, and the switch between the phone and the computer layout
    // (a phone turned sideways, a window made narrow)
    this.sheetObserver = new ResizeObserver(() => {
      if (phone.matches) {
        this.coverMap();
      }
    });
    this.sheetObserver.observe(document.getElementById('sidebar'));
    phone.addEventListener('change', this.switchLayout);
  },
  unmounted() {
    this.sheetObserver.disconnect();
    phone.removeEventListener('change', this.switchLayout);
  },
  methods: {
    // Reset variables when map is reset
    resetMap() {
      this.selectedAirport = false; // Reset selected airport on reset map
      this.headerText = 'Flight Isochrones ✈';
      this.selectedAirportCode = '';
      this.selectedAirportName = '';
      this.$refs.mapComponent.resetMapInternal();
      this.showRouteLegend = false;
      this.showWind = false;
      this.compareDirections = false;
    },

    // Toggle sidebar visibility
    toggleSidebar() {
      this.sidebarVisible = !this.sidebarVisible;
      
      // Shift map over when sidebar is opened / closed to ensure it is always in the middle of the map
      const map = this.$refs.mapComponent.map;
      
      // (on a phone the map is not padded: it slides up from under the sheet, see coverMap)
      if (map && !phone.matches) {
        
        // Decide the padding based on sidebar and table state
        const padding = sidebarPadding({ visible: this.sidebarVisible, table: this.showTable });
        
        // Animate globe movement
        map.easeTo({
          padding: padding,
          duration: 600 
        });
      }

      this.coverMap();
    },

    // On a phone the sheet changes height with what is in it (the intro, the controls, the table), and it
    // can be put away. Tell the stylesheets how much of the bottom of the screen it covers: the map slides
    // up by half of that, which keeps the globe in the middle of what is left, and the Mapbox logo and
    // credits sit just above the sheet (Map.vue).
    coverMap() {
      const covered = sheetCover({ visible: this.sidebarVisible });
      document.documentElement.style.setProperty('--sheet', `${covered}px`);
    },

    // Between the phone and the computer layout (a phone turned sideways, a window made narrow): the
    // computer layout pads the map for the sidebar, the phone layout does not
    switchLayout() {
      const map = this.$refs.mapComponent.map;

      if (map) {
        map.easeTo({
          padding: sidebarPadding({ visible: this.sidebarVisible, table: this.showTable }),
          duration: 300
        });
      }
      this.coverMap();
    },

    // Change header for when airport is selected
    handleAirportSelection({ selected, airportCode, airportName }) {

        this.selectedAirport = selected;
        this.selectedAirportCode = airportCode;
        this.selectedAirportName = airportName;

        if (this.selectedAirportName && this.selectedAirportCode) {
            this.headerText = `${this.selectedAirportName} (${this.selectedAirportCode}) ✈`;
        } else {
            this.headerText = 'Flight Isochrones ✈';
        }
    },

    
    handleShowTableUpdate(showTable) {
      this.showTable = showTable;
    },

    // Reset sidebar filter values when map is reset
    resetSidebarFilter() {
      this.$refs.sidebarComponent.resetSlider(); // Call the resetSlider method in Sidebar.vue
    },
    // Pass arguments from Sidebar to Map when filters are activated
    onFilterRoutes(duration, frequency) {
      this.filterDuration = duration;
      this.filterFrequency = frequency;
      this.$refs.mapComponent.filterRoutes(duration, frequency);
    },

    // Animate routes in Map when animate button on Sidebar is clicked
    onAnimateRoutes() {
      // Invoke animateRoutes in Map component
      this.$refs.mapComponent.animateRoutes();
    },

    // Pass route data to table from Map to Sidebar
    handleRoutesLoaded(routes) {
      this.routes = routes;
    },

    // Pass route symbology toggle value from sidebar to activate legend + other details
    handleToggleRouteLegend(value) {
            this.showRouteLegend = value;
        },

    // Pass wind toggle value from sidebar to activate the wind animation and legend
    handleToggleWind(value) {
            this.showWind = value;
        },

    // Pass direction comparison (outbound and inbound at once) from sidebar to activate its legend and popups
    handleToggleCompareDirections(value) {
            this.compareDirections = value;
        },
  },
};
</script>


<template>
  <div id="layout">
    <!-- Button for opening and closing the sidebar -->
    <div id="toggle-sidebar" @click="toggleSidebar">
      {{ sidebarVisible ? "<<" : ">>" }}
    </div>
    <Map
    id="map"
    ref="mapComponent"
    :showRouteLegend="showRouteLegend"
    :showWind="showWind"
    :compareDirections="compareDirections"
    @select-airport="handleAirportSelection"  
    @reset-filter="resetSidebarFilter"
    @routes-loaded="handleRoutesLoaded"
    />
    <Sidebar
    ref="sidebarComponent"
    :visible="sidebarVisible"
    :airportSelected="selectedAirport"
    :routes="routes"
    :headerText="headerText"
    :airportCode="selectedAirportCode"
    @filter-routes="onFilterRoutes"
    @toggle-route-legend="handleToggleRouteLegend"
    @toggle-wind="handleToggleWind"
    @toggle-compare-directions="handleToggleCompareDirections"
    @trigger-animation="onAnimateRoutes"
    @reset-map="resetMap"
    @update-show-table="handleShowTableUpdate"
    @toggle-sidebar="toggleSidebar"
    @show-attribution="showAttributionModal = true"
    />
    <AttributionModal 
    :visible="showAttributionModal"
    @close="showAttributionModal = false" />
  </div>
</template>

<style>
#layout {
  flex: 1;
  display: flex;
  position: relative;
  overflow-y: hidden;
  height: 100vh; /* Ensure layout spans full height */
  height: 100dvh; /* On a phone: the height that is left once the browser's own bars are up */
}

#toggle-sidebar {
  position: fixed;
  bottom: 15px;
  left: 10px;
  z-index: 2;
  cursor: pointer;
  color: #ffffff; /* White text */
  font-size: 20px;
  font-weight: bold;
  user-select: none; /* Prevent text selection */
  transition: color 0.3s; /* Smooth color transition */
}

#toggle-sidebar:hover {
  color: #a0a0a0; /* Gray color on hover */
}

#toggle-button {
  position: fixed;
  bottom: 10px;
  left: 10px;
  z-index: 2;
  padding: 8px 12px;
  cursor: pointer;
}

#map {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

/* On a phone the sidebar is a sheet along the bottom with its own button to put it away (Sidebar.vue) */
@media (max-width: 700px) {
  #toggle-sidebar {
    display: none;
  }

  /* (what shows under the sheet below the map, which has slid up: see Map.vue) */
  #layout {
    background-color: #0a0a0a;
  }
}
</style>
