package com.example.backend.example.infrastructure;

import com.example.backend.example.IExamples;
import com.example.backend.example.application.FindExampleUseCase;
import com.example.backend.example.application.port.IExampleRepository;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class ExampleConfiguration {
    @Bean
    IExamples examples(IExampleRepository repository) {
        return new FindExampleUseCase(repository);
    }
}
