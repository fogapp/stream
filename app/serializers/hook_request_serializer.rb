# typed: strict
# frozen_string_literal: true

# What the palette shows of Hook (PROPOSAL §7.9): a search hit, and a show
# with each season counted against what Stream already plays. Hook's own
# shapes (hook:app/serializers) are read here and nowhere else.
module HookRequestSerializer
  extend T::Sig

  sig do
    params(kind: Hook::Requests::Kind, hit: T::Hash[String, T.untyped], held: T.nilable(T.any(Movie, Show)))
      .returns(T::Hash[Symbol, T.untyped])
  end
  def self.hit_json(kind, hit, held)
    {
      kind: kind.serialize, provider: hit["provider"].to_s, external_id: hit["external_id"].to_s,
      title: hit["title"].to_s, year: hit["year"], overview: hit["overview"], poster_url: hit["poster_url"],
      network: hit["network"],
      # In Stream, and this profile may see it: the palette opens it there.
      in_stream_id: held&.id,
      # Wanted in Hook already (a film); a show's seasons say for themselves.
      requested: Array(hit["want_ids"]).any?,
      hook_show_id: hit["show_id"]
    }
  end

  sig do
    params(show: T::Hash[String, T.untyped], held: T.nilable(Show), on_disk: T::Set[[ Integer, T.nilable(Integer) ]])
      .returns(T::Hash[Symbol, T.untyped])
  end
  def self.show_json(show, held, on_disk)
    following = show["following"]
    {
      hook_show_id: show["id"].to_s, title: show["title"].to_s, year: show["year"], poster_url: show["poster_url"],
      network: show["network"] || show["web_channel"], in_stream_id: held&.id,
      following: following.is_a?(Hash) ? following["describe"].to_s.presence || "Followed" : nil,
      seasons: seasons_json(Array(show["seasons"]), on_disk)
    }
  end

  # A film just asked for (POST /hook/movies): the want to follow.
  sig { params(want: T::Hash[String, T.untyped]).returns(T::Hash[Symbol, T.untyped]) }
  def self.want_json(want)
    { id: want["id"].to_s, title: want["title"].to_s, status: want["status"].to_s, explain: sentence(want["explain"]) }
  end

  # Where a film asked for stands. Hook's own sentence says what it waits
  # on, until the film is here.
  sig { params(want: T::Hash[String, T.untyped], held: T.nilable(Movie), now: ActiveSupport::TimeWithZone).returns(T::Hash[Symbol, T.untyped]) }
  def self.movie_progress_json(want, held, now: Time.current)
    reading = Hook::Progress.film(piece(want["status"], want["active_grab"], held: !held.nil?), now: now)
    progress_json(Hook::Requests::Kind::Movie, want["title"], reading, held,
      detail: held ? nil : sentence(want["explain"]), episodes: nil, arrived: nil, hook_url: page(want["url"]))
  end

  # Where a show's seasons asked for stand: every episode Stream plays or
  # Hook wants, in the seasons named (all of them, when none is).
  sig do
    params(show: T::Hash[String, T.untyped], held: T.nilable(Show), on_disk: T::Set[[ Integer, T.nilable(Integer) ]],
      season_numbers: T::Array[Integer], now: ActiveSupport::TimeWithZone).returns(T::Hash[Symbol, T.untyped])
  end
  def self.show_progress_json(show, held, on_disk, season_numbers:, now: Time.current)
    seasons = Array(show["seasons"]).grep(Hash)
    seasons = seasons.select { |season| season_numbers.include?(season["season_number"].to_i) } if season_numbers.any?
    fetched = T.let([], T::Array[[ Integer, Integer ]])
    pieces = seasons.flat_map do |season|
      number = season["season_number"].to_i
      Array(season["episodes"]).grep(Hash).filter_map do |episode|
        episode_number = episode["episode_number"]
        here = on_disk.include?([ number, episode_number ])
        want = Array(episode["wants"]).grep(Hash).first
        next if !here && want.nil?

        fetched << [ number, episode_number ] if here && want && episode_number.is_a?(Integer)

        piece(want && want["status"], want && want["active_grab"], held: here)
      end
    end
    reading = Hook::Progress.show(pieces, now: now)
    progress_json(Hook::Requests::Kind::Show, show["title"], reading, held, detail: nil,
      episodes: { total: reading.total, in_stream: reading.held }, arrived: held ? arrived_json(fetched) : nil,
      hook_url: page(show["url"]))
  end

  sig do
    params(kind: Hook::Requests::Kind, title: T.untyped, reading: Hook::Progress::Reading, held: T.nilable(T.any(Movie, Show)),
      detail: T.nilable(String), episodes: T.nilable(T::Hash[Symbol, Integer]), arrived: T.nilable(T::Hash[Symbol, T.untyped]),
      hook_url: T.nilable(String))
      .returns(T::Hash[Symbol, T.untyped])
  end
  def self.progress_json(kind, title, reading, held, detail:, episodes:, arrived:, hook_url:)
    {
      kind: kind.serialize, title: title.to_s, phase: reading.phase.serialize, detail: detail,
      # 0 to 1, when there is something to measure; the seconds left, by the download client or Stream's estimate.
      progress: reading.fraction, eta_seconds: reading.eta_seconds,
      # A show opens as soon as its first episode is here.
      in_stream_id: held&.id, episodes: episodes,
      # A show: where what Hook fetched is, for the toast to open it there.
      arrived: arrived,
      # The want's (or show's) page in Hook, where a person settles what
      # Hook couldn't on its own: a download it couldn't verify, a delivery
      # it couldn't confirm.
      hook_url: hook_url
    }
  end
  private_class_method :progress_json

  # What Hook fetched (season, episode) that Stream now plays: the first
  # season with any, specials last, and which of its episodes. Episodes that
  # were here before anyone asked have no want in Hook, and aren't news.
  sig { params(fetched: T::Array[[ Integer, Integer ]]).returns(T.nilable(T::Hash[Symbol, T.untyped])) }
  def self.arrived_json(fetched)
    number = fetched.map(&:first).min_by { |season| [ season.zero? ? 1 : 0, season ] }
    return nil if number.nil?

    { season_number: number, episode_numbers: fetched.select { |season, _| season == number }.map(&:last).sort }
  end
  private_class_method :arrived_json

  # Hook's console page as Hook gave it, and only a web address: the
  # browser follows it as a link.
  sig { params(url: T.untyped).returns(T.nilable(String)) }
  def self.page(url)
    uri = URI.parse(url.to_s)
    uri.is_a?(URI::HTTP) && uri.host.present? ? uri.to_s : nil
  rescue URI::InvalidURIError
    nil
  end
  private_class_method :page

  # A want's status and its download, as Hook::Progress reads them.
  sig { params(status: T.untyped, grab: T.untyped, held: T::Boolean).returns(Hook::Progress::Piece) }
  def self.piece(status, grab, held:)
    grab = {} unless grab.is_a?(Hash)
    Hook::Progress::Piece.new(status: status&.to_s, percent: grab["progress"]&.to_f, started_at: time(grab["started_at"]),
      eta_at: time(grab["eta_at"]), held: held)
  end
  private_class_method :piece

  # Hook explains a want as { sentence:, basis:, at:, wait: }.
  sig { params(explain: T.untyped).returns(T.nilable(String)) }
  def self.sentence(explain)
    (explain.is_a?(Hash) ? explain["sentence"] : explain).to_s.presence
  end
  private_class_method :sentence

  sig { params(value: T.untyped).returns(T.nilable(ActiveSupport::TimeWithZone)) }
  def self.time(value)
    value.present? ? Time.zone.iso8601(value.to_s) : nil
  rescue ArgumentError
    nil
  end
  private_class_method :time

  # Specials last, as Stream's own season list has them.
  sig do
    params(seasons: T::Array[T.untyped], on_disk: T::Set[[ Integer, T.nilable(Integer) ]])
      .returns(T::Array[T::Hash[Symbol, T.untyped]])
  end
  def self.seasons_json(seasons, on_disk)
    rows = seasons.grep(Hash).map do |season|
      number = season["season_number"].to_i
      episodes = Array(season["episodes"]).grep(Hash)
      upcoming = episodes.reject { |episode| episode["aired"] }.filter_map { |episode| episode["air_date"].presence }.min
      {
        number: number, episodes: episodes.length, aired: episodes.count { |episode| episode["aired"] },
        in_stream: episodes.count { |episode| on_disk.include?([ number, episode["episode_number"] ]) },
        requested: episodes.count { |episode| Array(episode["wants"]).any? },
        next_air_date: upcoming
      }
    end
    rows.sort_by { |row| [ row[:number].zero? ? 1 : 0, row[:number] ] }
  end
  private_class_method :seasons_json
end
