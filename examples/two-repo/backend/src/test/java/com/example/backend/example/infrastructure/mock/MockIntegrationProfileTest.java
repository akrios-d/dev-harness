package com.example.backend.example.infrastructure.mock;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.backend.example.application.port.IExampleRepository;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class MockIntegrationProfileTest {
    private final ApplicationContextRunner context = new ApplicationContextRunner()
        .withUserConfiguration(MockExampleAdapter.class);

    @Test
    void defaultUsesSyntheticAdapterButPrivateCannotFallBackToMock() {
        context.run(application -> assertThat(application).hasSingleBean(IExampleRepository.class));
        context.withInitializer(application -> application.getEnvironment().setActiveProfiles("private"))
            .run(application -> assertThat(application).doesNotHaveBean(IExampleRepository.class));
    }
}
