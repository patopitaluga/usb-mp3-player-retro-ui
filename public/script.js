import { playerSteps } from './enum-player-status.mjs';
import { screenMainMenuComponent } from './components/screen__main-menu.mjs';
import { screenMusicPlayerComponent } from './components/screen__music-player.mjs';

const SPOTIFY_CLIENT_ID = '46949c7e28fa4626b444afd10323927c';
const SPOTIFY_REDIRECT_URI = 'https://patopitaluga.github.io/usb-mp3-player-retro-ui/';
const SPOTIFY_SCOPES = 'streaming user-read-email user-read-private';
const SPOTIFY_VERIFIER_KEY = 'spotify_pkce_verifier';
const SPOTIFY_STATE_KEY = 'spotify_auth_state';

const toBase64Url = (bytes) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/, '');

const createRandomString = (length) => {
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
};

const startSpotifyAuthorization = async () => {
  const verifier = createRandomString(64);
  const state = createRandomString(16);
  const challengeBytes = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  const challenge = toBase64Url(new Uint8Array(challengeBytes));

  sessionStorage.setItem(SPOTIFY_VERIFIER_KEY, verifier);
  sessionStorage.setItem(SPOTIFY_STATE_KEY, state);

  const authorizationUrl = new URL('https://accounts.spotify.com/authorize');
  authorizationUrl.search = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID,
    redirect_uri: SPOTIFY_REDIRECT_URI,
    response_type: 'code',
    scope: SPOTIFY_SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
  }).toString();

  window.location.assign(authorizationUrl);
};

const exchangeSpotifyCode = async (code, returnedState) => {
  const expectedState = sessionStorage.getItem(SPOTIFY_STATE_KEY);
  const verifier = sessionStorage.getItem(SPOTIFY_VERIFIER_KEY);
  sessionStorage.removeItem(SPOTIFY_STATE_KEY);
  sessionStorage.removeItem(SPOTIFY_VERIFIER_KEY);

  if (!expectedState || returnedState !== expectedState || !verifier) {
    throw new Error('Spotify authorization state validation failed. Please authorize again.');
  }

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: SPOTIFY_CLIENT_ID,
      grant_type: 'authorization_code',
      code,
      redirect_uri: SPOTIFY_REDIRECT_URI,
      code_verifier: verifier,
    }),
  });
  const tokenData = await response.json();

  if (!response.ok) {
    throw new Error(tokenData.error_description || 'Spotify token exchange failed.');
  }

  window.spotifyToken = tokenData.access_token;
};

if (screen.lockOrientation)
  screen.lockOrientation('portrait');

let timerDetectLongPress = setTimeout(() => {
}, 10);
let screenLit = setTimeout(() => {
}, 10);

let navStickXPosition = 0;
let navStickYPosition = 0;
let navTriggered = 0;
const Mp3player = {
  data() {
    return {
      // vdAudioElement: document.createElement('audio'),
      vdMainButtonPressed: false,
      vdPlayerStatus: playerSteps.OFF,
      vdScreenLit: false,
      vdMenuActive: 1,
      vdDraggingNav: false,
      vdDraggingNavDegree: 0,
      vdPlayerSteps: playerSteps,
      vdIsPlaying: false,
      vdTop: true,
      vdBackLight: false,
      vdSpotifyToken: '',
    }
  },
  mounted: async function() {
    /* this.vdAudioElement.preload = 'auto';
    const srcElement = document.createElement('source');
    srcElement.src = 'pato-improvisacion-guitarra.mp3';
    this.vdAudioElement.appendChild(srcElement);
    this.vdAudioElement.load(); */

    const authLink = document.getElementById('spotify-auth-link');
    authLink?.addEventListener('click', async (event) => {
      event.preventDefault();
      try {
        await startSpotifyAuthorization();
      } catch (error) {
        console.error('Could not start Spotify authorization:', error);
      }
    });

    const callbackParams = new URLSearchParams(window.location.search);
    const authorizationCode = callbackParams.get('code');
    if (authorizationCode) {
      try {
        await exchangeSpotifyCode(authorizationCode, callbackParams.get('state'));
        this.vdSpotifyToken = window.spotifyToken;
        window.initializeSpotifyPlayer();
      } catch (error) {
        console.error('Spotify authorization failed:', error);
      } finally {
        window.history.replaceState(null, document.title, `${window.location.pathname}${window.location.hash}`);
      }
    } else if (callbackParams.has('error')) {
      console.error('Spotify authorization failed:', callbackParams.get('error'));
      window.history.replaceState(null, document.title, `${window.location.pathname}${window.location.hash}`);
    }

    /**
     * This function will run when the user drags the document.
     *
     * @param {event} evt - The event sent automatically by the browser when this action is triggered.
     */
    const handleTouchMove = (_evt) => {
      if (!this.vdDraggingNav) return;

      /**
       * Define dragging position with mouse or touchscreen.
       */
      let draggingPos;
      if (_evt.changedTouches) draggingPos = [_evt.changedTouches[0].pageX, _evt.changedTouches[0].pageY];
      if (_evt.pageX) draggingPos = [_evt.pageX, _evt.pageY]; // debugging with mouse

      // if (draggingPos[1] > navStickYPosition) draggingPos[1] = navStickYPosition - 50;

      /**
       * Calculate rotation degree.
       */
      let degreeRot = Math.atan(
          Math.abs(navStickYPosition - draggingPos[1]) /
          // Math.abs(draggingPos[0] - navStickXPosition) // without stickyness
          Math.pow(draggingPos[0] - navStickXPosition, 2) * 300 // with stickyness
        )
        * -180 / Math.PI + 90;
      /** stickyness */
      // degreeRot *= Math.pow(draggingPos[0] - navStickXPosition, 2) * .01;

      if (draggingPos[0] < navStickXPosition) degreeRot = degreeRot * -1; // negative is dragging to the left.

      if (degreeRot > 40) { // max to the right
        degreeRot = 40;

        /* if in the main menu */
        if (this.vdPlayerStatus === playerSteps.MAIN_MENU && this.navTriggered !== 1) {
          this.vdMenuActive++;
          this.navTriggered = 1;
        }
      }

      if (degreeRot < -40) { // max to the left
        degreeRot = -40;

        /* if in the main menu */
        if (this.vdPlayerStatus === playerSteps.MAIN_MENU && this.navTriggered !== -1) {
          this.vdMenuActive--;
          this.navTriggered = -1;
        }
      }

      /**
       * Stop at first or last element.
       */
      if (degreeRot < 0 && this.navTriggered === playerSteps.MAIN_MENU) this.navTriggered = 0;
      if (degreeRot > 0 && this.navTriggered === -1) this.navTriggered = 0;

      if (this.vdMenuActive < 1)
        this.vdMenuActive = 1;
      if (this.vdMenuActive > 5)
        this.vdMenuActive = 5;
      this.vdDraggingNavDegree = degreeRot; // update vue data.
    };

    /**
     * This function will run when the user drags the document.
     *
     * @param {event} evt - The event sent automatically by the browser when this action is triggered.
     */
    const handleTouchEnd = (evt) => {
      this.vdDraggingNav = false;
      this.vdMainButtonPressed = false;
      this.vdDraggingNavDegree = 0;
      this.navTriggered = 0;
    };

    // return; // to disable it while testing.
    document.addEventListener('touchmove', handleTouchMove);
    document.addEventListener('touchend', handleTouchEnd);
    document.addEventListener('mousemove', handleTouchMove); // to mimic the behavior in desktop.
    document.addEventListener('mouseup', handleTouchEnd); // to mimic the behavior in desktop.
  },
  methods: {
    /**
     * Main button action
     */
    mtdMainButtonPressed: function() {
      this.vdMainButtonPressed = true;
      if (this.vdPlayerStatus === playerSteps.OFF) {
        this.vdPlayerStatus = playerSteps.STARTING;
        timerDetectLongPress = setTimeout(() => {
          if (this.vdMainButtonPressed) {
            this.mtdTurnOnBacklight();
            this.vdPlayerStatus = playerSteps.INTRO;
            setTimeout(() => {
              this.vdPlayerStatus = playerSteps.MAIN_MENU;
            }, 2000);
          }
        }, 1000);
        return;
      }
      if (this.vdPlayerStatus === playerSteps.MAIN_MENU) {
        this.mtdTurnOnBacklight();
        if (this.vdMenuActive === 1) {
          this.mtdStartMusicPlayerFeat();
        }

        /**
         * Detect longpress.
         */
        timerDetectLongPress = setTimeout(() => {
          if (this.vdMainButtonPressed) {
            this.vdPlayerStatus = playerSteps.TURNING_OFF;
            setTimeout(() => {
              this.vdPlayerStatus = playerSteps.OFF;
            }, 2000);
          }
        }, 2000);
        return;
      }
      if (this.vdPlayerStatus === playerSteps.MUSIC_PLAYER) {
        this.mtdTogglePlayAudio();
        return;
      }
    },

    /**
     * Main button action
     */
    mtdMainButtonReleased: function() {
      this.vdMainButtonPressed = false;
      clearTimeout(timerDetectLongPress);
      if (this.vdPlayerStatus === playerSteps.STARTING)
        this.vdPlayerStatus = playerSteps.OFF;
      // if (this.vdPlayerStatus === playerSteps.LOADING_MP)
    },

    /**
     * Start music player feature.
     */
    mtdStartMusicPlayerFeat: function() {
      this.vdPlayerStatus = playerSteps.LOADING_MP;

      setTimeout(() => {
        this.vdPlayerStatus = playerSteps.MUSIC_PLAYER;
      }, 2000);
    },

    /**
     * Start or pause playing the audio.
     */
    mtdTogglePlayAudio: function() {
      /* if (this.vdIsPlaying) {
        this.vdIsPlaying = false;
        this.vdAudioElement.pause();
        clearTimeout(this.vdTimer);
        return;
      }
      this.vdAudioElement.play(); */
      if (this.vdIsPlaying) {
        axios({
          method: 'put',
          url: 'https://api.spotify.com/v1/me/player/pause?device_id=' + window.spotifyDeviceId,
          data: { uris: ['spotify:track:0ofMkI3jzmGCElAOgOLeo3'], },
          headers: {
            'Authorization': 'Bearer ' + window.spotifyToken,
          },
        });
        this.vdIsPlaying = false;
        return;
      }

      // window.open('https://open.spotify.com/track/0ofMkI3jzmGCElAOgOLeo3?si=l4GNYzV7SWmawf6nLLcKDQ', '_blank');
      // window.location.href = ' :0ofMkI3jzmGCElAOgOLeo3';
      // document.querySelector('#main button').click();
      // document.querySelector('[title="Reproducir"]').click();
      this.vdIsPlaying = true;
      axios({
        method: 'put',
        url: 'https://api.spotify.com/v1/me/player/play?device_id=' + window.spotifyDeviceId,
        data: { uris: ['spotify:track:0ofMkI3jzmGCElAOgOLeo3'], },
        headers: {
          'Authorization': 'Bearer ' + window.spotifyToken,
        },
      });
    },

    /**
     *
     */
    mtdStartDraggingNav: function() {
      this.vdDraggingNav = true;

      navStickXPosition = document.querySelector('#nav').getBoundingClientRect().left + 6;
      navStickYPosition = document.querySelector('#nav').getBoundingClientRect().bottom;
    },

    /**
     *
     */
    mtdStopDraggingNav: function() {
      this.vdDraggingNav = false;
    },

    /**
     *
     *
     * @param {number} _ -
     */
    mtdMenuChanged: function(_) {
      this.vdMenuActive = _;
    },

    /**
     *
     */
    mtdTurnOnBacklight: function() {
      this.vdBackLight = true;
      setTimeout(() => {
        this.vdBackLight = false;
      }, 5000);
    },
  },
};

const usbMp3playerApp = Vue.createApp(Mp3player)

usbMp3playerApp.component('screen-music-player', screenMusicPlayerComponent);
usbMp3playerApp.component('screen-main-menu', screenMainMenuComponent);

usbMp3playerApp.mount('#app');
