"""A small convolutional network for 8x8 single-channel images."""
import torch.nn as nn


class SmallCNN(nn.Module):
    def __init__(self, channels: int = 16, num_classes: int = 10, dropout: float = 0.0):
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(1, channels, kernel_size=3, padding=1),             # (C, 8, 8)
            nn.ReLU(),
            nn.Conv2d(channels, 2 * channels, kernel_size=3, padding=1),  # (2C, 8, 8)
            nn.ReLU(),
            nn.MaxPool2d(2),                                              # (2C, 4, 4)
        )
        self.classifier = nn.Sequential(
            nn.Flatten(),
            nn.Dropout(dropout),
            nn.Linear(2 * channels * 4 * 4, 64),
            nn.ReLU(),
            nn.Linear(64, num_classes),
        )

    def forward(self, x):
        return self.classifier(self.features(x))
