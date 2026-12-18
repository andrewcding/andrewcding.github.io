import { createApp } from 'vue'
import App from './App.vue'

import './assets/main.css'

createApp(App).mount('#app')

// Safari asks before it zooms a page with two fingers, and is told no: two fingers zoom the map
// (the stylesheet says the same with touch-action, for the other browsers)
document.addEventListener('gesturestart', (event) => event.preventDefault())
