# typed: strict
# frozen_string_literal: true

# A creator's card and page (PROPOSAL §5.6), and the cards to pick one from.
module CreatorSerializer
  extend T::Sig

  sig { params(profile: Profile, creators: T::Array[Creator]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
  def self.list_json(profile, creators)
    feeds_json(profile, creators).zip(creators).map { |json, creator| json.merge(new_count: Creators::Results.new(T.must(creator)).new_count) }
  end

  # Cards for whoever's watching: what there is of each, not how it's found.
  sig { params(profile: Profile, creators: T::Array[Creator]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
  def self.feeds_json(profile, creators)
    images = ArtworkSerializer.index(creators)
    counts = Creators::Feed.counts(profile, creators)
    followed = CreatorFollow.where(profile: profile, creator_id: creators.map(&:id)).pluck(:creator_id).to_set
    creators.map do |creator|
      count = counts.fetch(creator.id, Creators::Feed::NONE)
      card(creator, images).merge(video_count: count[:videos], unwatched_count: count[:unwatched], latest: count[:latest], followed: followed.include?(creator.id))
    end
  end

  # Their page for whoever's watching. A kid gets who they are, without the
  # ways out to the rest of the internet.
  sig { params(profile: Profile, creator: Creator).returns(T::Hash[Symbol, T.untyped]) }
  def self.feed_json(profile, creator)
    links = profile.kid? ? [] : creator.facts.where(kind: CreatorFact::Kind::Link.serialize, hidden: false).to_a
    {
      **T.must(feeds_json(profile, [ creator ]).first), bio: creator.bio,
      bio_source_url: (creator.bio_source_url unless creator.locked?(:bio) || profile.kid?),
      links: links.map { |fact| fact_json(fact) }, roles: Creators::Feed.roles(creator)
    }
  end

  sig { params(creator: Creator, images: ArtworkSerializer::Index).returns(T::Hash[Symbol, T.untyped]) }
  def self.card(creator, images)
    pictures = ArtworkSerializer.images(images, creator)
    {
      id: creator.id, name: creator.name, real_name: creator.real_name, avatar: pictures["profile"], banner: pictures["backdrop"],
      identified_at: creator.identified_at
    }
  end

  sig { params(creator: Creator).returns(T::Hash[Symbol, T.untyped]) }
  def self.detail_json(creator)
    facts = creator.facts.reload.group_by(&:kind_enum)
    {
      **card(creator, ArtworkSerializer.index([ creator ])),
      bio: creator.bio, bio_source_url: (creator.bio_source_url unless creator.locked?(:bio)), wikidata_id: creator.wikidata_id,
      locked_fields: creator.locked_fields, identify_error: creator.identify_error, discovered_at: creator.discovered_at,
      discover_error: creator.discover_error, scanning: creator.scan_asked_at.present?, held_until: Pace.youtube.held_until, scans_automatically: Creators::Scan.automatic?,
      glance: Creators::Results.new(creator).glance, disk: Creators::Results.new(creator).disk,
      disk_budget_gb: creator.disk_budget_gb, get_shorts: creator.get_shorts,
      around: { people: creator.around.fetch("people", []), topics: creator.around.fetch("topics", []) },
      facts: CreatorFact::Kind.values.to_h { |kind| [ kind.serialize, facts.fetch(kind, []).map { |fact| fact_json(fact) } ] }
    }
  end

  sig { params(profile: Profile, creator: Creator, videos: T::Array[Video]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
  def self.feed_videos_json(profile, creator, videos)
    found = creator.videos.where(youtube_id: videos.map(&:youtube_id)).index_by(&:youtube_id)
    Channels::Catalog.cards(profile, videos).zip(videos).map do |card, video|
      match = found.fetch(T.must(video).youtube_id.to_s)
      card.merge(role: match.role_enum.serialize, found_id: match.id)
    end
  end

  # Whose page a library video was found for, to say it's right or wrong from
  # where it's watched.
  sig { params(video: Video).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
  def self.found_for(video)
    return [] if video.youtube_id.blank?

    told = CreatorVerdict.where(youtube_id: video.youtube_id).pluck(:creator_id, :reason).to_h
    CreatorVideo.where(youtube_id: video.youtube_id).includes(:creator).map do |found|
      { id: found.creator_id, name: T.must(found.creator).name, found_id: found.id, verdict: told[found.creator_id] }
    end
  end

  sig { params(fact: CreatorFact).returns(T::Hash[Symbol, T.untyped]) }
  def self.fact_json(fact)
    {
      id: fact.id, key: fact.key, value: fact.value, label: fact.label, platform: fact.platform_enum&.serialize, url: fact.url,
      source: fact.source_enum.serialize, source_url: fact.source_url, edited: fact.edited, hidden: fact.hidden,
      handle: fact.data["handle"], avatar_url: fact.data["avatar_url"], snippet: fact.data["snippet"],
      shared_name: fact.kind_enum == CreatorFact::Kind::Alias && fact.namesakes > 1
    }
  end

  sig { params(answer: Creators::IdentitySearch::Answer).returns(T::Hash[Symbol, T.untyped]) }
  def self.answer_json(answer)
    ids = answer.candidates.filter_map(&:wikidata_id)
    known = Creator.where(wikidata_id: ids).pluck(:wikidata_id, :id).to_h
    channels = CreatorFact.where(kind: CreatorFact::Kind::Channel.serialize, hidden: false,
      key: answer.candidates.flat_map { |candidate| candidate.channels.map(&:youtube_id) }).pluck(:key, :creator_id).to_h
    {
      candidates: answer.candidates.map do |candidate|
        {
          name: candidate.name, description: candidate.description, aliases: candidate.aliases, wikidata_id: candidate.wikidata_id,
          avatar_url: candidate.avatar_url,
          creator_id: known[candidate.wikidata_id] || candidate.channels.filter_map { |channel| channels[channel.youtube_id] }.first,
          channels: candidate.channels.map { |channel| { youtube_id: channel.youtube_id, title: channel.title, handle: channel.handle, subscribers: channel.subscribers } }
        }
      end,
      problems: answer.problems
    }
  end
end
