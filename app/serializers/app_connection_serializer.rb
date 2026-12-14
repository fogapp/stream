# typed: strict
# frozen_string_literal: true

# The other fog apps Stream can be connected to, as Settings › Integrations
# offers them (Fog::Api#integrations).
module AppConnectionSerializer
  extend T::Sig

  sig { params(integrations: T::Array[Fog::Api::Integration]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
  def self.list_json(integrations)
    integrations.map do |i|
      { app: i.app, role: i.role, installed: i.installed, state: i.state, incomplete: i.incomplete,
        consent: i.consent, restarts: i.restarts, problem: i.problem, connect_url: i.connect_url }
    end
  end
end
