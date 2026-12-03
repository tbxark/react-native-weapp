type RawLocation = {
  latitude: number;
  longitude: number;
  altitude: number;
  accuracy: number;
  verticalAccuracy?: number;
  speed?: number;
};
type WxError = { errMsg?: string };

declare const wx: {
  getLocation(options: { type: 'wgs84'; success(result: RawLocation): void; fail(error: WxError): void }): void;
};

export function getCurrentPositionAsync(): Promise<{
  coords: {
    latitude: number;
    longitude: number;
    altitude: number;
    accuracy: number;
    altitudeAccuracy: number | null;
    heading: null;
    speed: number | null;
  };
  timestamp: number;
}> {
  return new Promise((resolve, reject) => {
    wx.getLocation({
      type: 'wgs84',
      success(result) {
        resolve({
          coords: {
            latitude: result.latitude,
            longitude: result.longitude,
            altitude: result.altitude,
            accuracy: result.accuracy,
            altitudeAccuracy: result.verticalAccuracy ?? null,
            heading: null,
            speed: result.speed != null && result.speed >= 0 ? result.speed : null,
          },
          timestamp: Date.now(),
        });
      },
      fail(error) {
        reject(new Error(error.errMsg || 'wx.getLocation failed'));
      },
    });
  });
}
