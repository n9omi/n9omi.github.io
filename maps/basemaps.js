// XYZ in Web Mercator. NASA GIBS uses tile row before tile column.
// The NASA composites are historical backgrounds, independent of the data plotted on them.
(() => {
  const gibs = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/';
  const xyz = 'GoogleMapsCompatible_Level8/{z}/{y}/{x}';
  const nasa = '<a href="https://science.nasa.gov/earth/earth-observatory/">NASA Earth Observatory</a> · <a href="https://nasa-gibs.github.io/gibs-api-docs/">GIBS</a>';
  window.MAP_IMAGERY = {
    blue: {
      name: 'Blue Marble',
      description: 'NASA combined MODIS observations from August 2004 with shaded terrain and seafloor relief. Zoom in for finer detail from Esri World Imagery.',
      url: gibs + 'BlueMarble_ShadedRelief_Bathymetry/default/' + xyz + '.jpeg',
      maxNativeZoom: 8,
      attribution: '<a href="https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/">Blue Marble</a> · MODIS Aug 2004 · ' + nasa,
    },
    night: {
      name: 'Night Lights',
      description: 'NASA’s Black Marble combines VIIRS observations of outdoor light over 2016. Brightness alone cannot establish power use, production or changes since 2016.',
      url: gibs + 'VIIRS_Black_Marble/default/2016-01-01/' + xyz + '.png',
      maxNativeZoom: 8,
      attribution: '<a href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/">Black Marble</a> · VIIRS 2016 · ' + nasa,
    },
    satellite: {
      name: 'Satellite',
      description: 'Esri World Imagery combines aerial and satellite photographs. Acquisition dates and resolution vary by location and zoom.',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maxNativeZoom: 19,
      attribution: 'Imagery &copy; <a href="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer">Esri</a>, Vantor (formerly Maxar), Earthstar Geographics, GIS User Community',
    },
  };
})();
