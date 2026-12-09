package com.example.backend.example.infrastructure.mock;

import com.example.backend.example.ExampleEntry;
import com.example.backend.example.application.port.IExampleRepository;
import com.example.backend.example.infrastructure.seed.ExampleSeed;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Repository;
import org.springframework.context.annotation.Profile;

@Repository
@Profile("!private")
class MockExampleAdapter implements IExampleRepository {
    private final Map<String, ExampleEntry> store = ExampleSeed.entries();

    @Override
    public Optional<ExampleEntry> find(String id) {
        return Optional.ofNullable(store.get(id));
    }
}
