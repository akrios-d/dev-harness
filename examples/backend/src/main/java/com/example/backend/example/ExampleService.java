package com.example.backend.example;

import com.example.contracts.example.Example;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Service;

@Service
class ExampleService {

    private final Map<String, Example> store = Map.of("1", new Example("1").name("First example"));

    Optional<Example> find(String id) {
        return Optional.ofNullable(store.get(id));
    }
}
