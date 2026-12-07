package com.example.backend.example.infrastructure;

import com.example.backend.example.IExamples;
import com.example.backend.example.application.FindExampleUseCase;
import com.example.backend.example.application.port.IExampleRepository;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class ExampleConfiguration {
    @Bean
    IExamples examples(IExampleRepository repository, MeterRegistry registry) {
        var useCase = new FindExampleUseCase(repository);
        var found = registry.counter("example.lookups", "module", "example", "outcome", "found");
        var missing = registry.counter("example.lookups", "module", "example", "outcome", "not_found");
        return id -> {
            var result = useCase.find(id);
            (result.isPresent() ? found : missing).increment();
            return result;
        };
    }
}
