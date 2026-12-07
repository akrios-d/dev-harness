package com.example.backend.example.infrastructure;

import com.example.backend.example.ExampleEntry;
import com.example.backend.example.application.port.IExampleRepository;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Repository;
import org.springframework.context.annotation.Profile;

@Repository
@Profile("!private")
class InMemoryExampleAdapter implements IExampleRepository {
    private final Map<String, ExampleEntry> store = Map.of("1", new ExampleEntry("1", "First example"));

    @Override
    public Optional<ExampleEntry> find(String id) {
        return Optional.ofNullable(store.get(id));
    }
}
