/** Why a Monitoring album can't be moved to the Discogs wishlist */
export class MonitoredMoveError extends Error {
  constructor(
    message: string,
    readonly reason: 'not_monitored' | 'no_vinyl'
  ) {
    super(message);
    this.name = 'MonitoredMoveError';
  }
}
