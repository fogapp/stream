# typed: strict
# frozen_string_literal: true

module Creators
  # Wikidata and Wikipedia count as one, and allow few questions a minute.
  # Everything asked of either goes through here.
  module Wikimedia
    extend T::Sig

    sig do
      type_parameters(:R).params(client: UpstreamHttpClient, block: T.proc.returns(T.type_parameter(:R))).returns(T.type_parameter(:R))
    end
    def self.ask(client, &block)
      Pace.wikimedia.spend
      block.call
    rescue UpstreamHttpClient::RateLimitError => e
      error = T.cast(e, UpstreamHttpClient::Error)
      Pace.wikimedia.refused(error.message, retry_after: error.retry_after)
      raise
    rescue Pace::Wait
      raise if Pace.background

      # Somebody is looking at a page: it says so there.
      raise client.error_class, "it's had as many questions as it takes for now, so try again in a few minutes"
    end
  end
end
